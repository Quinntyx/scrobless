import type { CompactTrack, SearchCandidate, Track } from '../types'
import { extractArtists, normalizeArtistToken, normalizeTrackTitle } from './artistMatch'
import { classifyGenreMask } from './genres'
import { decodeListenerNames } from './magicLink'

interface ItunesRawTrack {
  trackId?: number
  trackName?: string
  artistName?: string
  collectionName?: string
  artworkUrl100?: string
  previewUrl?: string
  primaryGenreName?: string
  releaseDate?: string
  trackTimeMillis?: number
  trackViewUrl?: string
  wrapperType?: string
  kind?: string
}

interface ItunesResponse {
  resultCount?: number
  results?: ItunesRawTrack[]
}

const LOOKUP_CACHE_KEY = 'scrobless:itunes-lookup:v1'
const RESOLVE_CACHE_KEY = 'scrobless:itunes-resolve:v1'

interface CachedItunesTrack {
  id: number
  title: string
  artist: string
  album: string
  artworkUrl: string
  previewUrl: string
  primaryGenre: string
  releaseYear?: number
  durationMs?: number
  trackViewUrl?: string
}

function readJsonCache<T>(key: string): Record<string, T> {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Record<string, T>) : {}
  } catch {
    return {}
  }
}

function writeJsonCache<T>(key: string, data: Record<string, T>, maxEntries = 600): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  const saveTrimmed = (limit: number) => {
    const keys = Object.keys(data)
    if (keys.length > limit) {
      const trimmed: Record<string, T> = {}
      for (const k of keys.slice(keys.length - limit)) {
        trimmed[k] = data[k]
      }
      window.localStorage.setItem(key, JSON.stringify(trimmed))
      return
    }
    window.localStorage.setItem(key, JSON.stringify(data))
  }
  try {
    saveTrimmed(maxEntries)
  } catch {
    // Retry with half the cache size if browser localStorage quota is tight
    try {
      saveTrimmed(Math.max(200, Math.floor(maxEntries / 2)))
    } catch {
      // Ignore storage quota errors
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchItunesJson(url: string, retries = 3): Promise<ItunesResponse> {
  let attempt = 0
  while (true) {
    const res = await fetch(url)
    if (res.ok) {
      return (await res.json()) as ItunesResponse
    }
    if ((res.status === 429 || res.status === 403 || res.status >= 500) && attempt < retries) {
      attempt++
      await sleep(750 * attempt + Math.random() * 250)
      continue
    }
    throw new Error(`iTunes API error (${res.status})`)
  }
}

function toCachedTrack(r: ItunesRawTrack): CachedItunesTrack | null {
  if (!r.trackId || !r.trackName || !r.artistName || !r.previewUrl) return null
  const parsedYear = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined
  return {
    id: r.trackId,
    title: r.trackName,
    artist: r.artistName,
    album: r.collectionName || '',
    artworkUrl: (r.artworkUrl100 || '').replace('100x100bb', '300x300bb'),
    previewUrl: r.previewUrl,
    primaryGenre: r.primaryGenreName || 'Pop',
    releaseYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
    durationMs: typeof r.trackTimeMillis === 'number' && r.trackTimeMillis > 0 ? r.trackTimeMillis : undefined,
    trackViewUrl: r.trackViewUrl,
  }
}

const BANNED_SPAM_TERMS = [
  'karaoke',
  'originally performed by',
  'tribute to',
  'backing track',
  'instrumental version',
  'made famous by',
  'lullaby rendition',
  '8-bit',
  'piano tribute',
  'cover version',
  'soundalike',
  'ringtone',
]

function isSpamTrack(title: string, artist: string): boolean {
  const combined = `${title} ${artist}`.toLowerCase()
  return BANNED_SPAM_TERMS.some((term) => combined.includes(term))
}

/**
 * Scores an iTunes search result against a target (artist, title) from Last.fm.
 * Strongly filters out covers/karaoke/tributes and prefers clean original studio tracks.
 */
export function scoreItunesCandidate(
  candidate: ItunesRawTrack,
  targetArtist: string,
  targetTitle: string,
): number {
  if (!candidate.trackId || !candidate.trackName || !candidate.artistName || !candidate.previewUrl) {
    return -1000
  }
  if (isSpamTrack(candidate.trackName, candidate.artistName)) {
    return -500
  }

  const candArtists = extractArtists(candidate.artistName, candidate.trackName)
  const targetArtists = extractArtists(targetArtist, targetTitle)
  const normTargetArtist = normalizeArtistToken(targetArtist)

  let artistScore = 0
  const hasExactArtist =
    candArtists.some((a) => targetArtists.includes(a)) ||
    normalizeArtistToken(candidate.artistName).includes(normTargetArtist)
  if (hasExactArtist) {
    artistScore = 60
  } else {
    return -200
  }

  const candTitle = normalizeTrackTitle(candidate.trackName)
  const wantTitle = normalizeTrackTitle(targetTitle)
  let titleScore = 0
  if (candTitle === wantTitle) {
    titleScore = 60
  } else if (candTitle.includes(wantTitle) || wantTitle.includes(candTitle)) {
    titleScore = 30
  } else {
    return -100
  }

  // Reject silently dropping a requested remix/VIP/flip into the non-remix original
  const rawCandLower = candidate.trackName.toLowerCase()
  const rawWantLower = targetTitle.toLowerCase()
  const remixMarkerRe = /\b(remix|vip|flip|bootleg)\b/i
  if (remixMarkerRe.test(rawWantLower) && !remixMarkerRe.test(rawCandLower)) {
    return -150
  }

  // Penalize remixes/live/acoustic unless the target title itself requested them
  let versionPenalty = 0
  for (const tag of ['remix', 'live', 'acoustic', 'sped up', 'slowed', 'instrumental', 'demo', 'vacation']) {
    if (rawCandLower.includes(tag) && !rawWantLower.includes(tag)) {
      versionPenalty -= 25
    }
  }

  return artistScore + titleScore + versionPenalty
}

export interface ResolvedTrackResult {
  cached: CachedItunesTrack
  genreMask: number
}

/**
 * Resolves a single Last.fm `(artist, title)` pair to a playable iTunes track ID + metadata.
 */
export async function resolveTrackOnItunes(
  artist: string,
  title: string,
  lastfmTags: string[] = [],
): Promise<ResolvedTrackResult | null> {
  const cacheKey = `${normalizeArtistToken(artist)}|${normalizeTrackTitle(title)}`
  const resolveCache = readJsonCache<CachedItunesTrack | null>(RESOLVE_CACHE_KEY)
  if (Object.prototype.hasOwnProperty.call(resolveCache, cacheKey)) {
    const hit = resolveCache[cacheKey]
    if (!hit) return null
    return {
      cached: hit,
      genreMask: classifyGenreMask(hit.primaryGenre, lastfmTags),
    }
  }

  const cleanTitle = title.replace(/\s*[([]+[^)\]]*(remaster|deluxe|bonus)[^)\]]*[)\]]/gi, '').trim()
  const term = `${cleanTitle} ${artist}`.trim()
  const params = new URLSearchParams({
    term,
    entity: 'song',
    media: 'music',
    limit: '8',
  })

  try {
    const data = await fetchItunesJson(`https://itunes.apple.com/search?${params.toString()}`)
    const results = data.results ?? []
    let best: ItunesRawTrack | null = null
    let bestScore = -1

    for (const r of results) {
      const score = scoreItunesCandidate(r, artist, title)
      if (score > bestScore) {
        bestScore = score
        best = r
      }
    }

    const cached = best && bestScore >= 60 ? toCachedTrack(best) : null
    resolveCache[cacheKey] = cached
    writeJsonCache(RESOLVE_CACHE_KEY, resolveCache, 800)

    if (!cached) return null

    const lookupCache = readJsonCache<CachedItunesTrack>(LOOKUP_CACHE_KEY)
    lookupCache[String(cached.id)] = cached
    writeJsonCache(LOOKUP_CACHE_KEY, lookupCache, 800)

    return {
      cached,
      genreMask: classifyGenreMask(cached.primaryGenre, lastfmTags),
    }
  } catch {
    return null
  }
}

export interface PrimeItunesTrackInput {
  trackId?: number
  trackName?: string
  artistName?: string
  collectionName?: string
  artworkUrl100?: string
  previewUrl?: string
  primaryGenreName?: string
  releaseDate?: string
  trackTimeMillis?: number
  trackViewUrl?: string
}

/**
 * Seeds the persistent iTunes lookup cache with already-fetched Apple Music track payloads
 * (e.g. from Apple Music Artist Lookup) so immediate hydration requires zero extra requests.
 */
export function primeItunesLookupCache(rawTracks: readonly PrimeItunesTrackInput[]): void {
  if (rawTracks.length === 0) return
  const lookupCache = readJsonCache<CachedItunesTrack>(LOOKUP_CACHE_KEY)
  let added = 0
  for (const r of rawTracks) {
    const cached = toCachedTrack(r)
    if (cached && !lookupCache[String(cached.id)]) {
      lookupCache[String(cached.id)] = cached
      added++
    }
  }
  if (added > 0) {
    writeJsonCache(LOOKUP_CACHE_KEY, lookupCache, 6000)
  }
}

/**
 * Hydrates a list of CompactTrack entries from a magic link via batched iTunes Lookup requests
 * (80 IDs per request, cached in localStorage).
 */
export async function hydrateCompactTracks(
  compactTracks: readonly CompactTrack[],
  users: readonly string[],
  onProgress?: (loaded: number, total: number) => void,
): Promise<Track[]> {
  const lookupCache = readJsonCache<CachedItunesTrack>(LOOKUP_CACHE_KEY)
  const missingIds: number[] = []

  for (const ct of compactTracks) {
    if (!lookupCache[String(ct.id)]) {
      missingIds.push(ct.id)
    }
  }

  const chunkSize = 80
  let fetched = compactTracks.length - missingIds.length
  onProgress?.(fetched, compactTracks.length)

  for (let i = 0; i < missingIds.length; i += chunkSize) {
    const chunk = missingIds.slice(i, i + chunkSize)
    const url = `https://itunes.apple.com/lookup?id=${chunk.join(',')}`
    try {
      const data = await fetchItunesJson(url)
      for (const r of data.results ?? []) {
        const cached = toCachedTrack(r)
        if (cached) {
          lookupCache[String(cached.id)] = cached
        }
      }
    } catch {
      // Skip transient chunk failure so already-fetched chunks still succeed
    }
    fetched += chunk.length
    onProgress?.(Math.min(fetched, compactTracks.length), compactTracks.length)
  }

  if (missingIds.length > 0) {
    writeJsonCache(LOOKUP_CACHE_KEY, lookupCache, 6000)
  }

  const hydrated: Track[] = []
  for (const ct of compactTracks) {
    const info = lookupCache[String(ct.id)]
    if (!info || !info.previewUrl) continue
    hydrated.push({
      id: info.id,
      title: info.title,
      artist: info.artist,
      artists: extractArtists(info.artist, info.title),
      album: info.album,
      artworkUrl: info.artworkUrl,
      previewUrl: info.previewUrl,
      primaryGenre: info.primaryGenre,
      releaseYear: info.releaseYear,
      durationMs: info.durationMs,
      genreMask: ct.genreMask,
      listenerMask: ct.listenerMask,
      listeners: decodeListenerNames(ct.listenerMask, users),
      trackViewUrl: info.trackViewUrl,
    })
  }

  return hydrated
}

/**
 * Searches the live iTunes catalog for player guess autocomplete.
 */
export async function searchItunesCatalog(query: string, limit = 8): Promise<SearchCandidate[]> {
  const trimmed = query.trim()
  if (trimmed.length < 2) return []

  const params = new URLSearchParams({
    term: trimmed,
    entity: 'song',
    media: 'music',
    limit: String(limit),
  })

  try {
    const data = await fetchItunesJson(`https://itunes.apple.com/search?${params.toString()}`, 1)
    const seen = new Set<string>()
    const out: SearchCandidate[] = []

    for (const r of data.results ?? []) {
      if (!r.trackId || !r.trackName || !r.artistName) continue
      if (isSpamTrack(r.trackName, r.artistName)) continue
      const dedupeKey = `${normalizeTrackTitle(r.trackName)}|${normalizeArtistToken(r.artistName)}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      out.push({
        id: r.trackId,
        title: r.trackName,
        artist: r.artistName,
        artists: extractArtists(r.artistName, r.trackName),
        album: r.collectionName,
        artworkUrl: r.artworkUrl100,
      })
    }

    return out
  } catch {
    return []
  }
}
