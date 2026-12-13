import type { ChallengePayload, CompactTrack, LastfmPeriod } from '../types'
import { normalizeArtistToken, normalizeTrackTitle } from './artistMatch'
import { selectDynamicCategories } from './genres'
import { resolveTrackOnItunes } from './itunes'
import { getLastCompletedWeekCutoffTs } from './magicLink'
import { generateChallengeSeed } from './prng'

const LASTFM_API_BASE = 'https://ws.audioscrobbler.com/2.0/'

export interface AggregatedScrobbleTrack {
  artist: string
  title: string
  playcount: number
  listenerMask: number
  listenerCount: number
  tags: string[]
}

export interface LastfmUserProfile {
  username: string
  realname: string
  playcount: number
  avatarUrl: string
}

export interface BuildProgressUpdate {
  phase: 'users' | 'charts' | 'tags' | 'itunes' | 'done'
  message: string
  completed: number
  total: number
}

/**
 * Parses a pasted list of Last.fm usernames or profile URLs (separated by commas,
 * newlines, or whitespace) into deduplicated lowercase usernames (max 16 for bitmask).
 */
export function parseLastfmUsernames(raw: string): string[] {
  const tokens = raw
    .split(/[\n,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)

  const seen = new Set<string>()
  const users: string[] = []

  for (const token of tokens) {
    let cleaned = token.replace(/^@/, '')
    const urlMatch = cleaned.match(/last\.fm\/user\/([^/?#]+)/i)
    if (urlMatch?.[1]) {
      cleaned = decodeURIComponent(urlMatch[1])
    }
    const key = cleaned.toLowerCase()
    if (!cleaned || seen.has(key)) continue
    seen.add(key)
    users.push(cleaned)
    if (users.length >= 16) break
  }

  return users
}

async function lastfmRequest<T>(params: Record<string, string>, apiKey: string): Promise<T> {
  const qs = new URLSearchParams({
    ...params,
    api_key: apiKey.trim(),
    format: 'json',
  })
  const res = await fetch(`${LASTFM_API_BASE}?${qs.toString()}`)
  const data = (await res.json()) as T & { error?: number; message?: string }
  if (!res.ok || data.error) {
    throw new Error(data.message || `Last.fm API error (${data.error ?? res.status})`)
  }
  return data
}

export async function fetchLastfmUserInfo(username: string, apiKey: string): Promise<LastfmUserProfile> {
  interface Resp {
    user?: {
      name?: string
      realname?: string
      playcount?: string
      image?: Array<{ '#text'?: string; size?: string }>
    }
  }
  const data = await lastfmRequest<Resp>({ method: 'user.getinfo', user: username }, apiKey)
  const u = data.user
  const imgs = u?.image ?? []
  const avatar =
    imgs.find((i) => i.size === 'large')?.['#text'] ||
    imgs.find((i) => i.size === 'medium')?.['#text'] ||
    ''
  return {
    username: u?.name || username,
    realname: u?.realname || '',
    playcount: Number(u?.playcount || 0),
    avatarUrl: avatar,
  }
}

interface RawChartWeek {
  from: string
  to: string
}

async function fetchWeeklyChartList(username: string, apiKey: string): Promise<RawChartWeek[]> {
  interface Resp {
    weeklychartlist?: {
      chart?: RawChartWeek[] | RawChartWeek
    }
  }
  const data = await lastfmRequest<Resp>({ method: 'user.getweeklychartlist', user: username }, apiKey)
  const raw = data.weeklychartlist?.chart
  if (!raw) return []
  return Array.isArray(raw) ? raw : [raw]
}

interface RawTrackItem {
  name?: string
  playcount?: string
  artist?: { '#text'?: string; name?: string }
}

async function fetchWeeklyTrackChart(
  username: string,
  from: string,
  to: string,
  apiKey: string,
): Promise<Array<{ artist: string; title: string; playcount: number }>> {
  interface Resp {
    weeklytrackchart?: {
      track?: RawTrackItem[] | RawTrackItem
    }
  }
  const data = await lastfmRequest<Resp>(
    { method: 'user.getweeklytrackchart', user: username, from, to },
    apiKey,
  )
  const raw = data.weeklytrackchart?.track
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : [raw]
  return list
    .map((t) => ({
      artist: (t.artist?.['#text'] || t.artist?.name || '').trim(),
      title: (t.name || '').trim(),
      playcount: Math.max(1, Number(t.playcount || 1)),
    }))
    .filter((t) => t.artist && t.title)
}

async function fetchUserTopTracks(
  username: string,
  period: Exclude<LastfmPeriod, 'weeks4' | 'weeks12' | 'weeks26'>,
  limit: number,
  apiKey: string,
): Promise<Array<{ artist: string; title: string; playcount: number }>> {
  interface Resp {
    toptracks?: {
      track?: RawTrackItem[] | RawTrackItem
    }
  }
  const data = await lastfmRequest<Resp>(
    {
      method: 'user.gettoptracks',
      user: username,
      period,
      limit: String(Math.min(200, Math.max(10, limit))),
    },
    apiKey,
  )
  const raw = data.toptracks?.track
  if (!raw) return []
  const list = Array.isArray(raw) ? raw : [raw]
  return list
    .map((t) => ({
      artist: (t.artist?.name || t.artist?.['#text'] || '').trim(),
      title: (t.name || '').trim(),
      playcount: Math.max(1, Number(t.playcount || 1)),
    }))
    .filter((t) => t.artist && t.title)
}

const ARTIST_TAG_CACHE_KEY = 'scrobless:lfm-artist-tags:v1'

async function fetchArtistTopTags(artist: string, apiKey: string): Promise<string[]> {
  const key = normalizeArtistToken(artist)
  let cache: Record<string, string[]> = {}
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      cache = JSON.parse(window.localStorage.getItem(ARTIST_TAG_CACHE_KEY) || '{}') as Record<string, string[]>
      if (cache[key]) return cache[key]
    } catch {
      cache = {}
    }
  }

  interface Resp {
    toptags?: {
      tag?: Array<{ name?: string }>
    }
  }
  try {
    const data = await lastfmRequest<Resp>({ method: 'artist.gettoptags', artist, autocorrect: '1' }, apiKey)
    const tags = (data.toptags?.tag ?? [])
      .slice(0, 6)
      .map((t) => (t.name || '').toLowerCase().trim())
      .filter(Boolean)
    if (typeof window !== 'undefined' && window.localStorage) {
      cache[key] = tags
      try {
        window.localStorage.setItem(ARTIST_TAG_CACHE_KEY, JSON.stringify(cache))
      } catch {
        // Ignore quota errors
      }
    }
    return tags
  } catch {
    return []
  }
}

async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let nextIdx = 0

  async function loop() {
    while (true) {
      const idx = nextIdx++
      if (idx >= items.length) break
      results[idx] = await worker(items[idx], idx)
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => loop())
  await Promise.all(runners)
  return results
}

function periodToWeekCount(period: LastfmPeriod): number | null {
  if (period === 'weeks4') return 4
  if (period === 'weeks12') return 12
  if (period === 'weeks26') return 26
  return null
}

/**
 * Fetches tracks for a group of Last.fm usernames.
 * For `weeks4` / `weeks12` / `weeks26`, strictly queries completed historical weekly charts
 * ending at or before `cutoffTs` so new scrobbles never desync a shared lobby.
 */
export async function fetchGroupScrobbles(options: {
  users: string[]
  period: LastfmPeriod
  cutoffTs?: number
  apiKey: string
  maxCandidates?: number
  onProgress?: (update: BuildProgressUpdate) => void
}): Promise<{ tracks: AggregatedScrobbleTrack[]; cutoffTs: number }> {
  const { users, period, apiKey, maxCandidates = 140, onProgress } = options
  const cutoffTs = options.cutoffTs ?? getLastCompletedWeekCutoffTs()
  const weekCount = periodToWeekCount(period)

  const merged = new Map<string, AggregatedScrobbleTrack>()
  const addTrack = (artist: string, title: string, playcount: number, userIndex: number) => {
    const key = `${normalizeArtistToken(artist)}|${normalizeTrackTitle(title)}`
    if (!key || key === '|') return
    const bit = 1 << userIndex
    const existing = merged.get(key)
    if (existing) {
      existing.playcount += playcount
      if ((existing.listenerMask & bit) === 0) {
        existing.listenerMask |= bit
        existing.listenerCount += 1
      }
    } else {
      merged.set(key, {
        artist,
        title,
        playcount,
        listenerMask: bit,
        listenerCount: 1,
        tags: [],
      })
    }
  }

  if (weekCount !== null) {
    onProgress?.({
      phase: 'users',
      message: `Reading historical week indexes for ${users.length} Last.fm account${users.length > 1 ? 's' : ''}...`,
      completed: 0,
      total: users.length,
    })

    const userWeekJobs: Array<{ userIndex: number; username: string; from: string; to: string }> = []
    for (let i = 0; i < users.length; i++) {
      const username = users[i]
      const weeks = await fetchWeeklyChartList(username, apiKey)
      // Strictly keep completed historical weeks whose end timestamp <= cutoffTs
      const eligible = weeks
        .filter((w) => Number(w.to) <= cutoffTs)
        .sort((a, b) => Number(b.to) - Number(a.to))
        .slice(0, weekCount)
      for (const w of eligible) {
        userWeekJobs.push({ userIndex: i, username, from: w.from, to: w.to })
      }
      onProgress?.({
        phase: 'users',
        message: `Loaded historical weeks for ${username}`,
        completed: i + 1,
        total: users.length,
      })
    }

    let completedCharts = 0
    await runPool(userWeekJobs, 4, async (job) => {
      try {
        const rows = await fetchWeeklyTrackChart(job.username, job.from, job.to, apiKey)
        for (const r of rows) {
          addTrack(r.artist, r.title, r.playcount, job.userIndex)
        }
      } catch {
        // Ignore a single missing historical week chart
      } finally {
        completedCharts++
        onProgress?.({
          phase: 'charts',
          message: `Aggregating historical weeks (${completedCharts}/${userWeekJobs.length})...`,
          completed: completedCharts,
          total: Math.max(1, userWeekJobs.length),
        })
      }
    })
  } else {
    let doneUsers = 0
    await runPool(users, 3, async (username, idx) => {
      const rows = await fetchUserTopTracks(username, period as Exclude<LastfmPeriod, 'weeks4' | 'weeks12' | 'weeks26'>, 100, apiKey)
      for (const r of rows) {
        addTrack(r.artist, r.title, r.playcount, idx)
      }
      doneUsers++
      onProgress?.({
        phase: 'charts',
        message: `Fetched top tracks for ${username} (${doneUsers}/${users.length})`,
        completed: doneUsers,
        total: users.length,
      })
    })
  }

  // Deterministic ranking: prioritize tracks shared by more group members, then total plays,
  // then canonical artist/title tie-breaker so all devices sort identically!
  const ranked = Array.from(merged.values()).sort((a, b) => {
    const scoreA = a.listenerCount * 1000 + Math.min(a.playcount, 999)
    const scoreB = b.listenerCount * 1000 + Math.min(b.playcount, 999)
    if (scoreB !== scoreA) return scoreB - scoreA
    const keyA = `${normalizeArtistToken(a.artist)}|${normalizeTrackTitle(a.title)}`
    const keyB = `${normalizeArtistToken(b.artist)}|${normalizeTrackTitle(b.title)}`
    return keyA.localeCompare(keyB)
  })

  // Cap per-artist concentration so one artist doesn't dominate 30% of the game
  const artistCounts = new Map<string, number>()
  const balanced: AggregatedScrobbleTrack[] = []
  const maxPerArtist = Math.max(4, Math.ceil(maxCandidates / 15))

  for (const item of ranked) {
    const aKey = normalizeArtistToken(item.artist)
    const count = artistCounts.get(aKey) ?? 0
    if (count >= maxPerArtist) continue
    artistCounts.set(aKey, count + 1)
    balanced.push(item)
    if (balanced.length >= maxCandidates) break
  }

  // Enrich unique artists with Last.fm genre tags
  const uniqueArtists = Array.from(new Set(balanced.map((b) => b.artist)))
  const artistTagMap = new Map<string, string[]>()
  let doneTags = 0
  await runPool(uniqueArtists, 5, async (artist) => {
    const tags = await fetchArtistTopTags(artist, apiKey)
    artistTagMap.set(normalizeArtistToken(artist), tags)
    doneTags++
    onProgress?.({
      phase: 'tags',
      message: `Tagging genres (${doneTags}/${uniqueArtists.length} artists)...`,
      completed: doneTags,
      total: Math.max(1, uniqueArtists.length),
    })
  })

  for (const track of balanced) {
    track.tags = artistTagMap.get(normalizeArtistToken(track.artist)) ?? []
  }

  return { tracks: balanced, cutoffTs }
}

/**
 * Resolves an aggregated track list into a frozen ChallengePayload with playable iTunes IDs.
 */
export async function buildChallengeFromCandidates(options: {
  name: string
  users: string[]
  period: LastfmPeriod
  cutoffTs: number
  seed?: number
  candidates: AggregatedScrobbleTrack[]
  maxResolved?: number
  onProgress?: (update: BuildProgressUpdate) => void
}): Promise<ChallengePayload> {
  const { name, users, period, cutoffTs, candidates, maxResolved = 100, onProgress } = options
  const seed = options.seed ?? generateChallengeSeed()

  const resolvedRows = new Map<
    number,
    { id: number; listenerMask: number; primaryGenre: string; tags: string[]; releaseYear?: number }
  >()
  let processed = 0
  const toResolve = candidates.slice(0, Math.min(candidates.length, maxResolved + 40))

  // Polite concurrency of 3 against iTunes Search to stay comfortably under rate limits
  await runPool(toResolve, 3, async (cand) => {
    if (resolvedRows.size >= maxResolved) return
    const res = await resolveTrackOnItunes(cand.artist, cand.title, cand.tags)
    processed++
    if (res && !resolvedRows.has(res.cached.id) && resolvedRows.size < maxResolved) {
      resolvedRows.set(res.cached.id, {
        id: res.cached.id,
        listenerMask: cand.listenerMask || 1,
        primaryGenre: res.cached.primaryGenre,
        tags: cand.tags,
        releaseYear: res.cached.releaseYear,
      })
    }
    onProgress?.({
      phase: 'itunes',
      message: `Matching audio previews (${resolvedRows.size} ready, checked ${processed}/${toResolve.length})...`,
      completed: processed,
      total: Math.max(1, toResolve.length),
    })
  })

  const sortedRows = Array.from(resolvedRows.values()).sort((a, b) => a.id - b.id)
  if (sortedRows.length === 0) {
    throw new Error('No playable tracks could be matched on iTunes from those scrobbles.')
  }

  const { categories, masks } = selectDynamicCategories(sortedRows)
  const tracks: CompactTrack[] = sortedRows.map((row, idx) => ({
    id: row.id,
    genreMask: masks[idx] ?? 0,
    listenerMask: row.listenerMask,
  }))

  onProgress?.({
    phase: 'done',
    message: `Ready! ${tracks.length} playable tracks packed into magic link.`,
    completed: tracks.length,
    total: tracks.length,
  })

  return {
    version: 2,
    name: name.trim() || users.join(' + ') || 'Scrobless Group',
    seed,
    period,
    cutoffTs,
    users,
    categories,
    tracks,
  }
}

/**
 * Parses a pasted tracklist (`Artist - Track` per line) or a Last.fm CSV export
 * (`artist,album,track,date` or `artist,track`) so users can build challenges without an API key.
 */
export function parseManualOrCsvTracks(raw: string): AggregatedScrobbleTrack[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  const counts = new Map<string, AggregatedScrobbleTrack>()
  const add = (artist: string, title: string, plays = 1) => {
    const a = artist.replace(/^"|"$/g, '').trim()
    const t = title.replace(/^"|"$/g, '').trim()
    if (!a || !t) return
    if (a.toLowerCase() === 'artist' && (t.toLowerCase() === 'track' || t.toLowerCase() === 'title')) return
    const key = `${normalizeArtistToken(a)}|${normalizeTrackTitle(t)}`
    const existing = counts.get(key)
    if (existing) {
      existing.playcount += plays
    } else {
      counts.set(key, {
        artist: a,
        title: t,
        playcount: plays,
        listenerMask: 1,
        listenerCount: 1,
        tags: [],
      })
    }
  }

  for (const line of lines) {
    // Format 1: "Artist - Track" or "Artist — Track"
    const dashMatch = line.match(/^(.+?)\s+[-–—]\s+(.+)$/)
    if (dashMatch && !line.includes('","')) {
      add(dashMatch[1], dashMatch[2], 1)
      continue
    }
    // Format 2: CSV (last.fm export: artist,album,track,date OR artist,track,plays)
    const cols = parseCsvLine(line)
    if (cols.length >= 3 && Number.isNaN(Number(cols[2]))) {
      // Likely artist,album,track[,date]
      add(cols[0], cols[2], 1)
    } else if (cols.length >= 2) {
      const plays = cols[2] && !Number.isNaN(Number(cols[2])) ? Number(cols[2]) : 1
      add(cols[0], cols[1], plays)
    }
  }

  return Array.from(counts.values()).sort((a, b) => b.playcount - a.playcount)
}

function parseCsvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur.trim())
  return out
}
