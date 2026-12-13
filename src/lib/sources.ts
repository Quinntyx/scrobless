import type { ChallengePayload, CompactTrack } from '../types'
import { extractArtists, normalizeArtistToken, normalizeText, normalizeTrackTitle } from './artistMatch'
import { selectDynamicCategories } from './genres'
import { hydrateCompactTracks, primeItunesLookupCache, resolveTrackOnItunes, scoreItunesCandidate } from './itunes'
import { buildChallengeFromCandidates, fetchGroupScrobbles, type AggregatedScrobbleTrack } from './lastfm'
import { getLastCompletedWeekCutoffTs } from './magicLink'
import { generateChallengeSeed } from './prng'

export type GroupSourceKind = 'statsfm' | 'listenbrainz' | 'artists' | 'lastfm'

export interface SimpleProgress {
  message: string
  pct: number
}

export function getBundledLastfmApiKey(): string {
  return ((import.meta.env.VITE_LASTFM_API_KEY as string | undefined) || '').trim()
}

/**
 * Cleans a single username, profile URL (stats.fm, listenbrainz, last.fm), or artist name.
 */
export function normalizeSingleEntry(raw: string, kind: GroupSourceKind): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (kind === 'artists') return trimmed

  let cleaned = trimmed.replace(/^@/, '')
  const urlMatch = cleaned.match(
    /(?:stats\.fm|listenbrainz\.org\/user|last\.fm\/user)\/([^/?#]+)/i,
  )
  if (urlMatch?.[1]) {
    cleaned = decodeURIComponent(urlMatch[1])
  }
  return cleaned.trim()
}

/**
 * Parses a newline-delimited list of usernames, profile URLs, or artist names.
 */
export function parsePeopleInput(raw: string, kind: GroupSourceKind): string[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => normalizeSingleEntry(line, kind))
    .filter(Boolean)

  const maxEntries = kind === 'artists' ? 200 : 16
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of lines) {
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= maxEntries) break
  }
  return out
}

interface StatsFmTrackItem {
  streams?: number
  track?: {
    name?: string
    artists?: Array<{ name?: string }>
    externalIds?: { appleMusic?: string[] }
    appleMusicPreview?: string | null
  }
}

interface StatsFmArtistItem {
  artist?: {
    name?: string
    genres?: string[]
  }
}

const REMIX_MARKER_RE = /\b(remix|vip|flip|bootleg)\b/i

/**
 * Verifies that a hydrated iTunes track genuinely matches the expected artist/title from
 * stats.fm — rejecting bad Spotify->Apple Music crosswalk IDs where a remix silently
 * resolves to the original track (or drops the requested artist altogether).
 */
export function verifyHydratedTrackMatch(
  hydrated: { title: string; artist: string; artists?: string[] },
  expectedArtist: string,
  expectedTitle?: string,
): boolean {
  const hydratedArtists =
    hydrated.artists && hydrated.artists.length > 0
      ? hydrated.artists
      : extractArtists(hydrated.artist, hydrated.title)
  const expectedArtists = extractArtists(expectedArtist, expectedTitle ?? '')
  const hydratedTitleText = normalizeText(hydrated.title)

  const artistMatched = expectedArtists.some((want) => {
    if (!want) return false
    if (hydratedArtists.some((got) => got === want)) return true
    if (want.length >= 4 && hydratedArtists.some((got) => got.includes(want) || want.includes(got))) {
      return true
    }
    // Remixer credited in title, e.g. "Take Me Back (MYRNE Remix)"
    if (want.length >= 3 && hydratedTitleText.includes(want)) {
      return true
    }
    return false
  })
  if (!artistMatched) return false

  if (expectedTitle) {
    // If the source track was a remix/VIP/flip, reject a hydrated non-remix original
    if (REMIX_MARKER_RE.test(expectedTitle) && !REMIX_MARKER_RE.test(hydrated.title)) {
      return false
    }
    const wantTitle = normalizeTrackTitle(expectedTitle)
    const gotTitle = normalizeTrackTitle(hydrated.title)
    if (wantTitle && gotTitle && wantTitle !== gotTitle && !gotTitle.includes(wantTitle) && !wantTitle.includes(gotTitle)) {
      return false
    }
  }

  return true
}

async function fetchStatsFmJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`Could not load stats.fm profile (${res.status})`)
  }
  return (await res.json()) as T
}

async function fetchStatsFmUserTracks(
  username: string,
  cutoffMs: number,
): Promise<{ items: StatsFmTrackItem[]; artistGenres: Map<string, string[]> }> {
  const encoded = encodeURIComponent(username)
  const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000
  const afterMs = cutoffMs - ninetyDaysMs

  // Prefer historical window strictly ending at last completed Sunday UTC;
  // seamlessly fall back to range=months / lifetime for free or sparser accounts.
  const urls = [
    `https://api.stats.fm/api/v1/users/${encoded}/top/tracks?after=${afterMs}&before=${cutoffMs}&limit=200`,
    `https://api.stats.fm/api/v1/users/${encoded}/top/tracks?range=months&limit=200`,
    `https://api.stats.fm/api/v1/users/${encoded}/top/tracks?range=lifetime&limit=200`,
  ]

  let items: StatsFmTrackItem[] = []
  let lastErr: Error | null = null
  for (const url of urls) {
    try {
      const data = await fetchStatsFmJson<{ items?: StatsFmTrackItem[] }>(url)
      if (Array.isArray(data.items) && data.items.length > 0) {
        items = data.items
        break
      }
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err))
    }
  }

  if (items.length === 0 && lastErr) {
    throw new Error(`Couldn't find public stats.fm history for "${username}". Make sure their profile & top tracks are public.`)
  }

  // Opportunistically fetch top artists for richer genre tags
  const artistGenres = new Map<string, string[]>()
  try {
    const artistData = await fetchStatsFmJson<{ items?: StatsFmArtistItem[] }>(
      `https://api.stats.fm/api/v1/users/${encoded}/top/artists?range=months&limit=50`,
    )
    for (const entry of artistData.items ?? []) {
      const name = entry.artist?.name
      const genres = entry.artist?.genres ?? []
      if (name && genres.length > 0) {
        artistGenres.set(normalizeArtistToken(name), genres)
      }
    }
  } catch {
    // Genres will still be classified via iTunes primaryGenreName
  }

  return { items, artistGenres }
}

export async function buildStatsFmGroup(options: {
  name: string
  users: string[]
  seed?: number
  cutoffTs?: number
  onProgress?: (p: SimpleProgress) => void
}): Promise<ChallengePayload> {
  const { name, users, onProgress } = options
  const cutoffTs = options.cutoffTs ?? getLastCompletedWeekCutoffTs()
  const seed = options.seed ?? generateChallengeSeed()
  const cutoffMs = cutoffTs * 1000

  interface CandidateWithDirectId {
    artist: string
    title: string
    playcount: number
    listenerMask: number
    listenerCount: number
    appleMusicId: number | null
    tags: string[]
  }

  const merged = new Map<string, CandidateWithDirectId>()
  const allArtistGenres = new Map<string, string[]>()

  for (let i = 0; i < users.length; i++) {
    const username = users[i]
    onProgress?.({
      message: `Loading ${username}'s listening history...`,
      pct: Math.round(((i + 0.3) / (users.length + 1)) * 70),
    })

    const { items, artistGenres } = await fetchStatsFmUserTracks(username, cutoffMs)
    for (const [k, v] of artistGenres.entries()) {
      const prev = allArtistGenres.get(k) ?? []
      allArtistGenres.set(k, Array.from(new Set([...prev, ...v])))
    }

    const bit = 1 << i
    for (const row of items) {
      const t = row.track
      if (!t?.name || !t.artists || t.artists.length === 0) continue
      const artistStr = t.artists.map((a) => a.name).filter(Boolean).join(', ')
      if (!artistStr) continue

      const key = `${normalizeArtistToken(artistStr)}|${normalizeTrackTitle(t.name)}`
      const rawAppleId = t.externalIds?.appleMusic?.[0]
      const appleMusicId = rawAppleId && /^\d+$/.test(rawAppleId) ? Number(rawAppleId) : null
      const plays = Math.max(1, row.streams ?? 1)

      const existing = merged.get(key)
      if (existing) {
        existing.playcount += plays
        if ((existing.listenerMask & bit) === 0) {
          existing.listenerMask |= bit
          existing.listenerCount += 1
        }
        if (!existing.appleMusicId && appleMusicId) {
          existing.appleMusicId = appleMusicId
        }
      } else {
        const primaryArtistKey = normalizeArtistToken(t.artists[0]?.name || artistStr)
        merged.set(key, {
          artist: artistStr,
          title: t.name,
          playcount: plays,
          listenerMask: bit,
          listenerCount: 1,
          appleMusicId,
          tags: allArtistGenres.get(primaryArtistKey) ?? [],
        })
      }
    }
  }

  if (merged.size === 0) {
    throw new Error('No public tracks found for those stats.fm accounts.')
  }

  // Rank shared tracks first, then plays — keep the full uncapped pool across all accounts
  const selected = Array.from(merged.values()).sort((a, b) => {
    const scoreA = a.listenerCount * 1000 + Math.min(a.playcount, 999)
    const scoreB = b.listenerCount * 1000 + Math.min(b.playcount, 999)
    if (scoreB !== scoreA) return scoreB - scoreA
    return `${a.artist}|${a.title}`.localeCompare(`${b.artist}|${b.title}`)
  })

  // Fast path: tracks with Apple Music IDs directly from stats.fm resolve in batched lookups
  onProgress?.({ message: 'Preparing audio previews & genres...', pct: 76 })

  const directItems = selected.filter((s) => s.appleMusicId !== null)
  const fallbackItems = selected.filter((s) => s.appleMusicId === null)

  const resolvedRows = new Map<
    number,
    { id: number; listenerMask: number; primaryGenre: string; tags: string[]; releaseYear?: number }
  >()

  if (directItems.length > 0) {
    const prelimCompact: CompactTrack[] = directItems.map((d) => ({
      id: d.appleMusicId!,
      genreMask: 0,
      listenerMask: d.listenerMask,
    }))
    const hydrated = await hydrateCompactTracks(prelimCompact, users)
    const directById = new Map<number, CandidateWithDirectId>()
    const tagById = new Map<number, string[]>()
    for (const d of directItems) {
      if (d.appleMusicId) {
        directById.set(d.appleMusicId, d)
        const primaryArtistKey = normalizeArtistToken(d.artist.split(',')[0] || d.artist)
        tagById.set(d.appleMusicId, d.tags.length > 0 ? d.tags : allArtistGenres.get(primaryArtistKey) ?? [])
      }
    }
    const matchedDirectIds = new Set<number>()
    for (const h of hydrated) {
      const expected = directById.get(h.id)
      if (expected && !verifyHydratedTrackMatch(h, expected.artist, expected.title)) {
        // stats.fm Apple Music crosswalk pointed to a mismatched track or dropped a remix; retry via iTunes search
        continue
      }
      matchedDirectIds.add(h.id)
      resolvedRows.set(h.id, {
        id: h.id,
        listenerMask: h.listenerMask,
        primaryGenre: h.primaryGenre,
        tags: tagById.get(h.id) ?? [],
        releaseYear: h.releaseYear,
      })
    }
    for (const d of directItems) {
      if (d.appleMusicId && !matchedDirectIds.has(d.appleMusicId)) {
        fallbackItems.push(d)
      }
    }
  }

  // Politely resolve a bounded batch of tracks missing direct Apple Music IDs via iTunes Search
  const searchBatch = fallbackItems.slice(0, 20)
  for (let i = 0; i < searchBatch.length; i++) {
    const cand = searchBatch[i]
    const res = await resolveTrackOnItunes(cand.artist, cand.title, cand.tags)
    if (res && !resolvedRows.has(res.cached.id)) {
      resolvedRows.set(res.cached.id, {
        id: res.cached.id,
        listenerMask: cand.listenerMask,
        primaryGenre: res.cached.primaryGenre,
        tags: cand.tags,
        releaseYear: res.cached.releaseYear,
      })
    }
    onProgress?.({
      message: `Matching songs (${resolvedRows.size} ready)...`,
      pct: 80 + Math.round(((i + 1) / Math.max(1, searchBatch.length)) * 18),
    })
  }

  const sortedRows = Array.from(resolvedRows.values()).sort((a, b) => a.id - b.id)
  if (sortedRows.length === 0) {
    throw new Error('Could not find playable previews for those tracks.')
  }

  const { categories, masks } = selectDynamicCategories(sortedRows)
  const tracks: CompactTrack[] = sortedRows.map((row, idx) => ({
    id: row.id,
    genreMask: masks[idx] ?? 0,
    listenerMask: row.listenerMask,
  }))

  onProgress?.({ message: 'Ready!', pct: 100 })

  return {
    version: 2,
    name: name.trim() || users.join(' + '),
    seed,
    period: 'weeks12',
    cutoffTs,
    users,
    categories,
    tracks,
  }
}

export async function buildListenBrainzGroup(options: {
  name: string
  users: string[]
  seed?: number
  cutoffTs?: number
  onProgress?: (p: SimpleProgress) => void
}): Promise<ChallengePayload> {
  const { name, users, onProgress } = options
  const cutoffTs = options.cutoffTs ?? getLastCompletedWeekCutoffTs()
  const seed = options.seed ?? generateChallengeSeed()

  interface LbRecording {
    artist_name?: string
    track_name?: string
    listen_count?: number
  }
  interface LbResponse {
    payload?: {
      recordings?: LbRecording[]
    }
  }

  const merged = new Map<string, AggregatedScrobbleTrack>()
  for (let i = 0; i < users.length; i++) {
    const username = users[i]
    onProgress?.({
      message: `Loading ${username} from ListenBrainz...`,
      pct: Math.round(((i + 0.5) / (users.length + 1)) * 40),
    })

    let recs: LbRecording[] = []
    for (const range of ['half_yearly', 'all_time']) {
      const res = await fetch(
        `https://api.listenbrainz.org/1/stats/user/${encodeURIComponent(username)}/recordings?range=${range}&count=50`,
      )
      if (res.status === 404) {
        throw new Error(`Couldn't find ListenBrainz user "${username}".`)
      }
      if (res.ok) {
        const data = (await res.json()) as LbResponse
        if (data.payload?.recordings && data.payload.recordings.length > 0) {
          recs = data.payload.recordings
          break
        }
      }
    }

    const bit = 1 << i
    for (const r of recs) {
      const artist = (r.artist_name || '').trim()
      const title = (r.track_name || '').trim()
      if (!artist || !title) continue
      const key = `${normalizeArtistToken(artist)}|${normalizeTrackTitle(title)}`
      const plays = Math.max(1, r.listen_count ?? 1)
      const existing = merged.get(key)
      if (existing) {
        existing.playcount += plays
        if ((existing.listenerMask & bit) === 0) {
          existing.listenerMask |= bit
          existing.listenerCount += 1
        }
      } else {
        merged.set(key, {
          artist,
          title,
          playcount: plays,
          listenerMask: bit,
          listenerCount: 1,
          tags: [],
        })
      }
    }
  }

  const candidates = Array.from(merged.values()).sort(
    (a, b) => b.listenerCount * 1000 + b.playcount - (a.listenerCount * 1000 + a.playcount),
  )

  if (candidates.length === 0) {
    throw new Error('No public ListenBrainz stats found for those usernames.')
  }

  return buildChallengeFromCandidates({
    name: name.trim() || users.join(' + '),
    users,
    period: 'weeks12',
    cutoffTs,
    seed,
    candidates,
    maxResolved: 100,
    onProgress: (u) => {
      const ratio = u.total > 0 ? u.completed / u.total : 1
      onProgress?.({ message: u.message, pct: 40 + Math.round(ratio * 60) })
    },
  })
}

export interface StatsFmArtistCandidate {
  id?: number
  name?: string
  followers?: number
  genres?: string[]
  externalIds?: { appleMusic?: string[] }
}

interface StatsFmArtistSearchResult {
  items?: {
    artists?: StatsFmArtistCandidate[]
  }
}

interface StatsFmArtistTrack {
  name?: string
  spotifyPopularity?: number
  artists?: Array<{ name?: string }>
  externalIds?: { appleMusic?: string[] }
}

const ARTIST_SPAM_TERMS = [
  'karaoke',
  'originally performed by',
  'tribute to',
  'backing track',
  'instrumental version',
  'made famous by',
  'lullaby',
  '8-bit',
  'piano tribute',
  'cover version',
  'soundalike',
  'ringtone',
  'commentary',
  'sped up',
  'slowed',
  'demo version',
  'a cappella',
  'acappella',
  'interlude',
  'skit',
  'voice memo',
  'concert intro',
  'prelude',
  'overture',
  'prologue',
  'epilogue',
  '(mixed)',
  '[mixed]',
  '(demo)',
  '[demo]',
]

// Matches live / livestream / unplugged / radio-session recordings in parenthetical, bracketed,
// or hyphen-suffixed form — while preserving studio songs like "Long Live", "Live Forever",
// and "Live and Let Die".
const LIVE_TITLE_RE =
  /(?:[([]\s*[^)\]]*\b(?:live|livestream|mtv unplugged|unplugged|spotify sessions?|bbc radio|tiny desk|in session|studio session|sessions?)\b[^)\]]*[)\]]|\s+-\s+(?:live\b.*|mtv unplugged.*|unplugged.*|livestream.*|spotify session.*|recorded live.*)$)/i

const LIVE_ALBUM_RE =
  /(?:[([]\s*[^)\]]*\b(?:live|livestream|mtv unplugged|unplugged|spotify sessions?|in concert)\b[^)\]]*[)\]]|\b(?:mtv unplugged|live at |live in |live from |live on |in concert|spotify sessions|livestream version)\b)/i

const VARIANT_PAREN_RE =
  /[([]\s*([^)\]]*\b(?:remix|reimagined|acoustic|extended|club mix|vip|flip|edit|rework|stripped|orchestral|piano version|harp version|club version|mix)\b[^)\]]*)[)\]]/i

const VARIANT_HYPHEN_RE =
  /\s+-\s+(.*\b(?:remix|acoustic|extended|club mix|vip|flip|edit|rework|stripped|orchestral|instrumental|mix)\b.*)$/i

const ALLOWED_EDITION_RE =
  /\b(taylor's version|original mix|album version|single version|radio edit|explicit|clean|deluxe|remaster)\b/i

const NON_SONG_GENRE_RE =
  /^(video game|spoken word|audiobooks?|comedy|children's music|holiday|christmas|fitness & workout)$/i

const MIN_ARTIST_SONG_DURATION_MS = 85_000

export interface ExcludeTrackMeta {
  durationMs?: number
  primaryGenre?: string
  expectedArtist?: string
}

/**
 * Returns true for non-studio clutter in curated artist pools: live/livestream/unplugged
 * recordings, short intros/interludes/outros/skits (< 85s), non-song genres (e.g. Video Game
 * soundtrack cues), third-party remixes/edits where the requested artist is NOT the remixer,
 * multi-song live medleys, karaoke/tributes, DJ "(Mixed)" edits, and demos.
 */
export function isExcludedArtistTrack(
  title: string,
  album = '',
  meta: ExcludeTrackMeta = {},
): boolean {
  const lowTitle = title.toLowerCase()
  const lowAlbum = album.toLowerCase()
  if (ARTIST_SPAM_TERMS.some((term) => lowTitle.includes(term) || lowAlbum.includes(term))) {
    return true
  }
  if (LIVE_TITLE_RE.test(title) || (album && LIVE_ALBUM_RE.test(album))) {
    return true
  }
  // Multi-song live medleys such as "Choker/Stressed Out/Migraine/Morph"
  if ((title.match(/\//g) || []).length >= 2) {
    return true
  }
  if (meta.primaryGenre && NON_SONG_GENRE_RE.test(meta.primaryGenre.trim())) {
    return true
  }
  const durationMs = meta.durationMs ?? 0
  if (durationMs > 0 && durationMs < MIN_ARTIST_SONG_DURATION_MS) {
    return true
  }
  if (
    /^\s*(?:intro|outro)\s*$/i.test(title) ||
    (/\b(?:intro|outro)\b/i.test(title) && (durationMs === 0 || durationMs < 130_000))
  ) {
    return true
  }

  // Drop third-party remixes/alternate versions unless the requested artist is the remixer
  // (e.g. keep "Take Me Back (MYRNE Remix)" for MYRNE, drop "Cure For Me (Vintage Culture Remix)" for AURORA)
  const wantArtist = meta.expectedArtist ? normalizeArtistToken(meta.expectedArtist) : ''
  const pm = title.match(VARIANT_PAREN_RE)
  if (pm) {
    const inside = pm[1]
    if (!ALLOWED_EDITION_RE.test(inside)) {
      const insideNorm = normalizeText(inside)
      if (!wantArtist || !insideNorm.includes(wantArtist)) {
        return true
      }
    }
  }
  const hm = title.match(VARIANT_HYPHEN_RE)
  if (hm) {
    const after = hm[1]
    if (!ALLOWED_EDITION_RE.test(after)) {
      const afterNorm = normalizeText(after)
      if (!wantArtist || !afterNorm.includes(wantArtist)) {
        return true
      }
    }
  }

  return false
}

function artistCatalogTitleKey(title: string): string {
  const stripped = title.replace(
    /\s*[([]\s*(?:from\s+[^)\]]+|lvl\.\d+)\s*[)\]]/gi,
    '',
  )
  return normalizeTrackTitle(stripped)
}

function versionSortRank(title: string): number {
  const low = title.toLowerCase()
  if (/\b(remix|reimagined|acoustic|vip|flip|edit|instrumental)\b/.test(low)) {
    return 1
  }
  return 0
}

/**
 * Selects the best stats.fm artist candidate for `artistName`, disambiguating homonyms
 * (such as EDM duo "RIOT" vs 1980s metal band "Riot") using exact casing, follower count,
 * and genre overlap with the rest of the group.
 */
export function pickBestStatsFmArtistCandidate(
  artistName: string,
  candidates: readonly StatsFmArtistCandidate[],
  groupGenreWeights: ReadonlyMap<string, number>,
): StatsFmArtistCandidate | null {
  const targetNorm = normalizeArtistToken(artistName)
  const trimmedInput = artistName.trim()
  const hasDistinctCasing = /[A-Z]/.test(trimmedInput.slice(1))

  const eligible = candidates.filter((a) => {
    if (!a.id || !a.name) return false
    const normCand = normalizeArtistToken(a.name)
    return (
      normCand === targetNorm ||
      (targetNorm.length >= 4 && (normCand.includes(targetNorm) || targetNorm.includes(normCand)))
    )
  })
  if (eligible.length === 0) return null

  const maxGenreWeight = Math.max(1, ...Array.from(groupGenreWeights.values(), (v) => v))

  let best: StatsFmArtistCandidate | null = null
  let bestScore = -Infinity

  for (const cand of eligible) {
    const candName = (cand.name ?? '').trim()
    const isExactNorm = normalizeArtistToken(candName) === targetNorm
    let score = isExactNorm ? 100 : 40

    // Exact casing bonus when user typed distinctive casing (e.g. "RIOT", "WRLD", "ODESZA")
    if (candName === trimmedInput) {
      score += hasDistinctCasing ? 28 : 8
    }

    // Follower credibility so 0-follower stubs never beat established artists
    const followers = Math.max(0, cand.followers ?? 0)
    score += Math.log10(followers + 1) * 12

    // Group genre affinity: fraction of this candidate's genres that align with the group's peers
    const genres = cand.genres ?? []
    if (groupGenreWeights.size > 0 && genres.length > 0) {
      let weightedMatches = 0
      for (const g of genres) {
        const w = groupGenreWeights.get(g.toLowerCase()) ?? 0
        if (w > 0) {
          weightedMatches += 0.5 + 0.5 * (w / maxGenreWeight)
        }
      }
      const affinityRatio = Math.min(1, weightedMatches / genres.length)
      score += affinityRatio * 65
    }

    if (score > bestScore) {
      bestScore = score
      best = cand
    }
  }

  return best
}

async function searchStatsFmArtistCandidates(artistName: string): Promise<StatsFmArtistCandidate[]> {
  try {
    const searchRes = await fetch(
      `https://api.stats.fm/api/v1/search/elastic?query=${encodeURIComponent(artistName)}&type=artist&limit=10`,
    )
    if (!searchRes.ok) return []
    const searchData = (await searchRes.json()) as StatsFmArtistSearchResult
    return searchData.items?.artists ?? []
  } catch {
    return []
  }
}

async function fetchStatsFmTracksForArtistId(
  artistId: number,
  limit: number,
  expectedArtist: string,
  minPopularity = 0,
): Promise<Array<{ id: number; title: string; spotifyPopularity: number }>> {
  try {
    // Note: stats.fm /artists/{id}/tracks returns HTTP 500 when `offset` is passed,
    // but accepts up to `limit=200` directly in a single request.
    const tracksRes = await fetch(
      `https://api.stats.fm/api/v1/artists/${artistId}/tracks?limit=${limit}`,
    )
    if (!tracksRes.ok) return []
    const tracksData = (await tracksRes.json()) as { items?: StatsFmArtistTrack[] }
    const items = (tracksData.items ?? [])
      .filter(
        (t) =>
          t.name &&
          t.externalIds?.appleMusic?.[0] &&
          /^\d+$/.test(t.externalIds.appleMusic[0]) &&
          (t.spotifyPopularity ?? 0) >= minPopularity &&
          !isExcludedArtistTrack(t.name, '', { expectedArtist }),
      )
      .sort((a, b) => {
        const vr = versionSortRank(a.name!) - versionSortRank(b.name!)
        if (vr !== 0) return vr
        return (b.spotifyPopularity ?? 0) - (a.spotifyPopularity ?? 0)
      })

    const seenTitles = new Set<string>()
    const tracks: Array<{ id: number; title: string; spotifyPopularity: number }> = []
    for (const t of items) {
      const titleKey = artistCatalogTitleKey(t.name!)
      if (!titleKey || seenTitles.has(titleKey)) continue
      seenTitles.add(titleKey)
      const numId = Number(t.externalIds!.appleMusic![0])
      if (Number.isFinite(numId) && numId > 0) {
        tracks.push({ id: numId, title: t.name!, spotifyPopularity: t.spotifyPopularity ?? 0 })
      }
    }
    return tracks
  } catch {
    return []
  }
}

interface ItunesArtistLookupSong {
  wrapperType?: string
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

async function fetchJsonWithRetry(url: string, retries = 2): Promise<Response | null> {
  let attempt = 0
  while (true) {
    try {
      const res = await fetch(url)
      if (res.ok) return res
      if ((res.status === 429 || res.status === 403 || res.status >= 500) && attempt < retries) {
        attempt++
        await new Promise((r) => setTimeout(r, 600 * attempt))
        continue
      }
      return null
    } catch {
      if (attempt < retries) {
        attempt++
        await new Promise((r) => setTimeout(r, 600 * attempt))
        continue
      }
      return null
    }
  }
}

async function findAppleArtistIdByName(artistName: string): Promise<string | null> {
  const params = new URLSearchParams({
    term: artistName,
    entity: 'musicArtist',
    limit: '5',
  })
  const res = await fetchJsonWithRetry(`https://itunes.apple.com/search?${params.toString()}`, 1)
  if (!res) return null
  try {
    const data = (await res.json()) as {
      results?: Array<{ wrapperType?: string; artistId?: number; artistName?: string }>
    }
    const targetNorm = normalizeArtistToken(artistName)
    const artists = (data.results ?? []).filter((r) => r.wrapperType === 'artist' && r.artistId && r.artistName)
    const exact = artists.find((r) => normalizeArtistToken(r.artistName!) === targetNorm)
    const picked = exact ?? artists[0]
    return picked?.artistId ? String(picked.artistId) : null
  } catch {
    return null
  }
}

/**
 * Fetches an artist's Apple Music catalog ranked by Apple Music popularity, excluding live,
 * livestream, unplugged, medley, and spam releases, and primes the local lookup cache.
 */
async function fetchItunesSongsByAppleArtistId(
  appleArtistId: string,
  expectedArtist: string,
  cutoffYear?: number,
): Promise<Array<{ id: number; title: string; artist: string; primaryGenre: string; releaseYear?: number }>> {
  const res = await fetchJsonWithRetry(
    `https://itunes.apple.com/lookup?id=${encodeURIComponent(appleArtistId)}&entity=song&limit=200`,
    2,
  )
  if (!res) return []
  try {
    const data = (await res.json()) as { results?: ItunesArtistLookupSong[] }
    const songs = (data.results ?? [])
      .filter(
        (r): r is Required<Pick<ItunesArtistLookupSong, 'trackId' | 'trackName' | 'artistName' | 'previewUrl'>> & ItunesArtistLookupSong =>
          r.wrapperType === 'track' &&
          Boolean(r.trackId && r.trackName && r.artistName && r.previewUrl) &&
          !isExcludedArtistTrack(r.trackName!, r.collectionName ?? '', {
            durationMs: r.trackTimeMillis,
            primaryGenre: r.primaryGenreName,
            expectedArtist,
          }),
      )
      // Stable sort preserves Apple Music's native popularity ranking within studio tracks
      // while pushing remixes/acoustics behind studio originals.
      .sort((a, b) => versionSortRank(a.trackName) - versionSortRank(b.trackName))

    const seen = new Set<string>()
    const rawAccepted: ItunesArtistLookupSong[] = []
    const out: Array<{ id: number; title: string; artist: string; primaryGenre: string; releaseYear?: number }> = []
    for (const r of songs) {
      if (!verifyHydratedTrackMatch({ title: r.trackName, artist: r.artistName }, expectedArtist)) continue
      const parsedYear = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined
      if (cutoffYear && parsedYear && parsedYear > cutoffYear) continue
      const key = `${normalizeArtistToken(r.artistName)}|${artistCatalogTitleKey(r.trackName)}`
      if (seen.has(key)) continue
      seen.add(key)
      rawAccepted.push(r)
      out.push({
        id: r.trackId,
        title: r.trackName,
        artist: r.artistName,
        primaryGenre: r.primaryGenreName || 'Pop',
        releaseYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
      })
    }
    primeItunesLookupCache(rawAccepted)
    return out
  } catch {
    return []
  }
}

export async function buildArtistsGroup(options: {
  name: string
  artists: string[]
  seed?: number
  cutoffTs?: number
  onProgress?: (p: SimpleProgress) => void
}): Promise<ChallengePayload> {
  const { name, artists, onProgress } = options
  const cutoffTs = options.cutoffTs ?? getLastCompletedWeekCutoffTs()
  const seed = options.seed ?? generateChallengeSeed()
  const cutoffYear = cutoffTs > 0 ? new Date(cutoffTs * 1000).getUTCFullYear() : undefined
  const statsFmLimit = artists.length <= 20 ? 200 : 100

  const CONCURRENCY = 6

  // Stage 1a: Search candidate matches for all artists to build a group-wide genre profile
  const candidateLists: StatsFmArtistCandidate[][] = new Array(artists.length)
  for (let i = 0; i < artists.length; i += CONCURRENCY) {
    const batch = artists.slice(i, i + CONCURRENCY)
    onProgress?.({
      message: `Finding artists (${Math.min(i + batch.length, artists.length)}/${artists.length})...`,
      pct: Math.round(((i + batch.length * 0.5) / Math.max(1, artists.length)) * 28),
    })
    const results = await Promise.all(batch.map((artist) => searchStatsFmArtistCandidates(artist)))
    for (let j = 0; j < batch.length; j++) {
      candidateLists[i + j] = results[j]
    }
  }

  // Tally dominant genre tags from unambiguous artists (only 1 established exact-name match)
  const groupGenreWeights = new Map<string, number>()
  for (let i = 0; i < artists.length; i++) {
    const targetNorm = normalizeArtistToken(artists[i])
    const exactEstablished = candidateLists[i].filter(
      (a) => a.id && a.name && normalizeArtistToken(a.name) === targetNorm && (a.followers ?? 0) >= 1000,
    )
    if (exactEstablished.length === 1) {
      for (const g of exactEstablished[0].genres ?? []) {
        const key = g.toLowerCase()
        groupGenreWeights.set(key, (groupGenreWeights.get(key) ?? 0) + 1)
      }
    }
  }

  // Stage 1b: Pick the best candidate per artist using group genre affinity
  const matchedArtists = artists.map((artist, i) =>
    pickBestStatsFmArtistCandidate(artist, candidateLists[i], groupGenreWeights),
  )

  const resolvedRows = new Map<
    number,
    { id: number; listenerMask: number; primaryGenre: string; tags: string[]; releaseYear?: number }
  >()
  const acceptedPerArtist = new Map<string, number>()
  const seenHydratedKeys = new Set<string>()
  const seenBaseArtistTitleKeys = new Set<string>()

  // Stage 2 (PRIMARY): Popularity-ranked Apple Music Artist Lookup for every matched artist.
  // Apple Music /lookup?id=<artistId>&entity=song&limit=200 returns songs ranked by true Apple Music
  // popularity with live preview URLs directly (avoiding stats.fm's unsorted insertion order and
  // Spotify->Apple Music crosswalk mismatches), while filtering out live/livestream/unplugged clutter.
  const APPLE_LOOKUP_CONCURRENCY = 4
  const appleLookupTargets: Array<{ artistName: string; appleArtistId: string; tags: string[] }> = []
  for (let i = 0; i < artists.length; i++) {
    const matched = matchedArtists[i]
    const appleArtistId = matched?.externalIds?.appleMusic?.[0]
    if (appleArtistId && /^\d+$/.test(appleArtistId)) {
      appleLookupTargets.push({
        artistName: artists[i],
        appleArtistId,
        tags: matched?.genres ?? [],
      })
    }
  }

  for (let i = 0; i < appleLookupTargets.length; i += APPLE_LOOKUP_CONCURRENCY) {
    const batch = appleLookupTargets.slice(i, i + APPLE_LOOKUP_CONCURRENCY)
    onProgress?.({
      message: `Loading top songs (${Math.min(i + batch.length, appleLookupTargets.length)}/${appleLookupTargets.length} artists)...`,
      pct: 28 + Math.round(((i + batch.length * 0.5) / Math.max(1, appleLookupTargets.length)) * 42),
    })

    const results = await Promise.all(
      batch.map((target) =>
        fetchItunesSongsByAppleArtistId(target.appleArtistId, target.artistName, cutoffYear),
      ),
    )

    for (let j = 0; j < batch.length; j++) {
      const target = batch[j]
      const artistKey = normalizeArtistToken(target.artistName)
      for (const song of results[j]) {
        const titleKey = artistCatalogTitleKey(song.title)
        const dedupeKey = `${normalizeArtistToken(song.artist)}|${titleKey}`
        const baseKey = `${artistKey}|${titleKey}`
        if (seenHydratedKeys.has(dedupeKey) || seenBaseArtistTitleKeys.has(baseKey) || resolvedRows.has(song.id)) {
          continue
        }
        seenHydratedKeys.add(dedupeKey)
        seenBaseArtistTitleKeys.add(baseKey)
        acceptedPerArtist.set(artistKey, (acceptedPerArtist.get(artistKey) ?? 0) + 1)
        resolvedRows.set(song.id, {
          id: song.id,
          listenerMask: 0,
          primaryGenre: song.primaryGenre,
          tags: target.tags,
          releaseYear: song.releaseYear,
        })
      }
    }
  }

  // Stage 2b (SECONDARY SUPPLEMENT): Fetch stats.fm artist tracks to catch featured collabs and
  // official remixes not listed under the artist's primary Apple Music catalog, skipping anything
  // already covered by Stage 2 or excluded as live/spam.
  const directCandidates = new Map<
    number,
    { expectedArtist: string; expectedTitle: string; tags: string[] }
  >()

  for (let i = 0; i < artists.length; i += CONCURRENCY) {
    const batchIndices = Array.from(
      { length: Math.min(CONCURRENCY, artists.length - i) },
      (_, j) => i + j,
    )
    onProgress?.({
      message: `Checking collabs & remixes (${Math.min(i + batchIndices.length, artists.length)}/${artists.length} artists)...`,
      pct: 70 + Math.round(((i + batchIndices.length * 0.5) / Math.max(1, artists.length)) * 12),
    })

    const trackLists = await Promise.all(
      batchIndices.map((idx) => {
        const matched = matchedArtists[idx]
        if (!matched?.id) return Promise.resolve([])
        const artistName = artists[idx]
        const alreadyLoaded = acceptedPerArtist.get(normalizeArtistToken(artistName)) ?? 0
        // When Apple Music already provided a solid studio catalog, only pull genuinely popular
        // collabs/remixes from stats.fm so 0-popularity deep cuts never pollute the pool.
        const minPop = alreadyLoaded >= 15 ? 25 : 0
        return fetchStatsFmTracksForArtistId(matched.id, statsFmLimit, artistName, minPop)
      }),
    )

    for (let j = 0; j < batchIndices.length; j++) {
      const artistIdx = batchIndices[j]
      const artistName = artists[artistIdx]
      const artistKey = normalizeArtistToken(artistName)
      const matched = matchedArtists[artistIdx]
      for (const item of trackLists[j]) {
        if (resolvedRows.has(item.id) || directCandidates.has(item.id)) continue
        const baseKey = `${artistKey}|${artistCatalogTitleKey(item.title)}`
        if (seenBaseArtistTitleKeys.has(baseKey)) continue
        directCandidates.set(item.id, {
          expectedArtist: artistName,
          expectedTitle: item.title,
          tags: matched?.genres ?? [],
        })
      }
    }
  }

  if (directCandidates.size > 0) {
    onProgress?.({ message: 'Preparing audio previews & genres...', pct: 82 })
    const compactBatch: CompactTrack[] = Array.from(directCandidates.keys()).map((id) => ({
      id,
      genreMask: 0,
      listenerMask: 0,
    }))
    const hydrated = await hydrateCompactTracks(compactBatch, [], (loaded, total) => {
      const ratio = total > 0 ? loaded / total : 1
      onProgress?.({
        message: `Loading extra previews (${loaded}/${total})...`,
        pct: 82 + Math.round(ratio * 10),
      })
    })

    for (const h of hydrated) {
      const meta = directCandidates.get(h.id)
      if (!meta) continue
      if (
        isExcludedArtistTrack(h.title, h.album, {
          durationMs: h.durationMs,
          primaryGenre: h.primaryGenre,
          expectedArtist: meta.expectedArtist,
        })
      ) {
        continue
      }
      if (!verifyHydratedTrackMatch(h, meta.expectedArtist, meta.expectedTitle)) {
        // Reject bad stats.fm Apple Music crosswalks (e.g. a remix resolving to the non-remix original)
        continue
      }
      if (cutoffYear && h.releaseYear && h.releaseYear > cutoffYear) {
        continue
      }
      const titleKey = artistCatalogTitleKey(h.title)
      const dedupeKey = `${normalizeArtistToken(h.artist)}|${titleKey}`
      const artistKey = normalizeArtistToken(meta.expectedArtist)
      const baseKey = `${artistKey}|${titleKey}`
      if (seenHydratedKeys.has(dedupeKey) || seenBaseArtistTitleKeys.has(baseKey) || resolvedRows.has(h.id)) {
        continue
      }
      seenHydratedKeys.add(dedupeKey)
      seenBaseArtistTitleKeys.add(baseKey)
      acceptedPerArtist.set(artistKey, (acceptedPerArtist.get(artistKey) ?? 0) + 1)

      resolvedRows.set(h.id, {
        id: h.id,
        listenerMask: 0,
        primaryGenre: h.primaryGenre,
        tags: meta.tags,
        releaseYear: h.releaseYear,
      })
    }
  }

  // Stage 3: Fallback ONLY for artists that still have 0 tracks. Resolve their Apple Music artist ID
  // first so we still use popularity-ranked /lookup?entity=song rather than newest-first /search.
  const fallbackTargets = artists
    .map((artistName, index) => ({ name: artistName, index }))
    .filter((entry) => (acceptedPerArtist.get(normalizeArtistToken(entry.name)) ?? 0) === 0)
    .slice(0, 20)
  let consecutiveFailures = 0
  for (let i = 0; i < fallbackTargets.length; i++) {
    const { name: artist, index } = fallbackTargets[i]
    const tags = matchedArtists[index]?.genres ?? []
    onProgress?.({
      message: `Searching remaining artists (${artist})...`,
      pct: 92 + Math.round(((i + 1) / Math.max(1, fallbackTargets.length)) * 7),
    })

    try {
      const foundAppleArtistId = await findAppleArtistIdByName(artist)
      if (foundAppleArtistId) {
        const catalogSongs = await fetchItunesSongsByAppleArtistId(foundAppleArtistId, artist, cutoffYear)
        if (catalogSongs.length > 0) {
          consecutiveFailures = 0
          const artistKey = normalizeArtistToken(artist)
          for (const song of catalogSongs) {
            const dedupeKey = `${normalizeArtistToken(song.artist)}|${normalizeTrackTitle(song.title)}`
            const baseKey = `${artistKey}|${normalizeTrackTitle(song.title)}`
            if (seenHydratedKeys.has(dedupeKey) || seenBaseArtistTitleKeys.has(baseKey) || resolvedRows.has(song.id)) {
              continue
            }
            seenHydratedKeys.add(dedupeKey)
            seenBaseArtistTitleKeys.add(baseKey)
            acceptedPerArtist.set(artistKey, (acceptedPerArtist.get(artistKey) ?? 0) + 1)
            resolvedRows.set(song.id, {
              id: song.id,
              listenerMask: 0,
              primaryGenre: song.primaryGenre,
              tags,
              releaseYear: song.releaseYear,
            })
          }
          continue
        }
      }

      const params = new URLSearchParams({
        term: artist,
        entity: 'song',
        attribute: 'artistTerm',
        limit: '50',
      })
      const res = await fetch(`https://itunes.apple.com/search?${params.toString()}`)
      if (!res.ok) {
        consecutiveFailures++
        if (consecutiveFailures >= 2 && resolvedRows.size > 0) break
        continue
      }
      consecutiveFailures = 0
      const data = (await res.json()) as {
        results?: Array<{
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
        }>
      }

      const seenTitles = new Set<string>()
      const rawFallbackAccepted: ItunesArtistLookupSong[] = []
      const sortedResults = (data.results ?? [])
        .filter(
          (r) =>
            r.trackId &&
            r.trackName &&
            r.artistName &&
            r.previewUrl &&
            !isExcludedArtistTrack(r.trackName, r.collectionName ?? '', {
              durationMs: r.trackTimeMillis,
              primaryGenre: r.primaryGenreName,
              expectedArtist: artist,
            }),
        )
        .sort((a, b) => versionSortRank(a.trackName!) - versionSortRank(b.trackName!))

      for (const r of sortedResults) {
        if (!r.trackId || !r.trackName || !r.artistName || !r.previewUrl) continue
        const score = scoreItunesCandidate(r, artist, r.trackName)
        if (score < 60) continue
        if (!verifyHydratedTrackMatch({ title: r.trackName, artist: r.artistName }, artist)) continue
        const parsedYear = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined
        if (cutoffYear && parsedYear && parsedYear > cutoffYear) continue
        const normTitle = normalizeTrackTitle(r.trackName)
        if (seenTitles.has(normTitle) || resolvedRows.has(r.trackId)) continue
        seenTitles.add(normTitle)
        rawFallbackAccepted.push(r)
        resolvedRows.set(r.trackId, {
          id: r.trackId,
          listenerMask: 0,
          primaryGenre: r.primaryGenreName || 'Pop',
          tags,
          releaseYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
        })
      }
      primeItunesLookupCache(rawFallbackAccepted)
    } catch {
      consecutiveFailures++
      if (consecutiveFailures >= 2 && resolvedRows.size > 0) break
    }

    if (i + 1 < fallbackTargets.length) {
      await new Promise((r) => setTimeout(r, 250))
    }
  }

  const sortedRows = Array.from(resolvedRows.values()).sort((a, b) => a.id - b.id)
  if (sortedRows.length === 0) {
    throw new Error('Could not find songs for those artists. Check spelling and try again.')
  }

  const { categories, masks } = selectDynamicCategories(sortedRows)
  const tracks: CompactTrack[] = sortedRows.map((row, idx) => ({
    id: row.id,
    genreMask: masks[idx] ?? 0,
    listenerMask: row.listenerMask,
  }))

  onProgress?.({ message: 'Ready!', pct: 100 })

  return {
    version: 2,
    name: name.trim() || artists.slice(0, 3).join(', '),
    seed,
    period: 'overall',
    cutoffTs,
    users: artists.slice(0, 16),
    categories,
    tracks,
  }
}

export async function buildGroupFromSource(options: {
  source: GroupSourceKind
  name: string
  entries: string[]
  seed?: number
  cutoffTs?: number
  apiKey?: string
  onProgress?: (p: SimpleProgress) => void
}): Promise<ChallengePayload> {
  const { source, name, entries, seed, cutoffTs, apiKey: explicitApiKey, onProgress } = options

  if (source === 'statsfm') {
    return buildStatsFmGroup({ name, users: entries, seed, cutoffTs, onProgress })
  }
  if (source === 'listenbrainz') {
    return buildListenBrainzGroup({ name, users: entries, seed, cutoffTs, onProgress })
  }
  if (source === 'artists') {
    return buildArtistsGroup({ name, artists: entries, seed, cutoffTs, onProgress })
  }

  const apiKey = explicitApiKey || getBundledLastfmApiKey()
  if (!apiKey) {
    throw new Error('Last.fm requires a site API key. Use stats.fm, ListenBrainz, or Artists instead.')
  }
  const effectiveCutoff = cutoffTs ?? getLastCompletedWeekCutoffTs()
  const { tracks: candidates, cutoffTs: usedCutoff } = await fetchGroupScrobbles({
    users: entries,
    period: 'weeks12',
    cutoffTs: effectiveCutoff,
    apiKey,
    maxCandidates: 130,
    onProgress: (u) => {
      const ratio = u.total > 0 ? u.completed / u.total : 1
      onProgress?.({ message: u.message, pct: Math.round(ratio * 50) })
    },
  })
  return buildChallengeFromCandidates({
    name,
    users: entries,
    period: 'weeks12',
    cutoffTs: usedCutoff,
    seed,
    candidates,
    maxResolved: 100,
    onProgress: (u) => {
      const ratio = u.total > 0 ? u.completed / u.total : 1
      onProgress?.({ message: u.message, pct: 50 + Math.round(ratio * 50) })
    },
  })
}
