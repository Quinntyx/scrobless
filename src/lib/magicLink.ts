import { deflateSync, inflateSync } from 'fflate'
import type { ChallengePayload, CompactTrack, LastfmPeriod, LiveLobbyConfig, LobbySourceKind } from '../types'
import { fnv1a32 } from './prng'

const PERIOD_TO_CODE: Record<LastfmPeriod, number> = {
  overall: 0,
  '12month': 1,
  '6month': 2,
  '3month': 3,
  '1month': 4,
  weeks4: 5,
  weeks12: 6,
  weeks26: 7,
}

const CODE_TO_PERIOD: Record<number, LastfmPeriod> = {
  0: 'overall',
  1: '12month',
  2: '6month',
  3: '3month',
  4: '1month',
  5: 'weeks4',
  6: 'weeks12',
  7: 'weeks26',
}

const FROZEN_PREFIX = 'c='
const LIVE_PREFIX = 'l='
const BINARY_VERSION_V1 = 1
const BINARY_VERSION_V2 = 2

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

/**
 * Returns the Unix timestamp (seconds) of the most recent completed UTC Sunday 00:00:00,
 * guaranteeing that all Last.fm weekly charts ending at or before this timestamp are immutable.
 */
export function getLastCompletedWeekCutoffTs(now: Date = new Date()): number {
  const utcDay = now.getUTCDay() // 0 = Sun, 1 = Mon, ...
  const daysBack = utcDay === 0 ? 7 : utcDay
  const cutoff = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysBack, 0, 0, 0)
  return Math.floor(cutoff / 1000)
}

export function formatCutoffDate(cutoffTs: number): string {
  if (!cutoffTs) return 'All Time'
  const d = new Date(cutoffTs * 1000)
  return d.toISOString().slice(0, 10)
}

/**
 * Encodes a frozen ChallengePayload into a compact compressed base64url string for `#c=...`.
 *
 * Uses v2 when custom dynamic categories are present (keeping full backwards compatibility
 * with v1 links on decode).
 */
export function encodeChallenge(payload: ChallengePayload): string {
  const te = new TextEncoder()
  const nameBytes = te.encode(payload.name.trim().slice(0, 80))
  const users = payload.users.slice(0, 16)
  const userByteArrays = users.map((u) => te.encode(u.trim().slice(0, 64)))
  const hasDynamicCategories = payload.categories !== undefined
  const categoryByteArrays = hasDynamicCategories
    ? payload.categories!.slice(0, 4).map((c) => te.encode(c.trim().slice(0, 32)))
    : []
  const tracks = payload.tracks.slice(0, 600)

  const headerSize =
    1 +
    4 +
    4 +
    1 +
    1 +
    nameBytes.length +
    1 +
    userByteArrays.reduce((sum, b) => sum + 1 + b.length, 0) +
    (hasDynamicCategories ? 1 + categoryByteArrays.reduce((sum, b) => sum + 1 + b.length, 0) : 0) +
    2
  const totalSize = headerSize + tracks.length * 9

  const raw = new Uint8Array(totalSize)
  const view = new DataView(raw.buffer)
  let offset = 0

  raw[offset++] = hasDynamicCategories ? BINARY_VERSION_V2 : BINARY_VERSION_V1
  view.setUint32(offset, payload.seed >>> 0, false)
  offset += 4
  view.setUint32(offset, Math.max(0, Math.floor(payload.cutoffTs)) >>> 0, false)
  offset += 4
  raw[offset++] = PERIOD_TO_CODE[payload.period] ?? 6

  raw[offset++] = nameBytes.length
  raw.set(nameBytes, offset)
  offset += nameBytes.length

  raw[offset++] = userByteArrays.length
  for (const ub of userByteArrays) {
    raw[offset++] = ub.length
    raw.set(ub, offset)
    offset += ub.length
  }

  if (hasDynamicCategories) {
    raw[offset++] = categoryByteArrays.length
    for (const cb of categoryByteArrays) {
      raw[offset++] = cb.length
      raw.set(cb, offset)
      offset += cb.length
    }
  }

  view.setUint16(offset, tracks.length, false)
  offset += 2

  for (const t of tracks) {
    const id = Math.max(0, Math.floor(t.id))
    const hi = Math.floor(id / 0x100000000) & 0xffff
    const lo = id >>> 0
    view.setUint16(offset, hi, false)
    offset += 2
    view.setUint32(offset, lo, false)
    offset += 4
    raw[offset++] = t.genreMask & 0xff
    view.setUint16(offset, t.listenerMask & 0xffff, false)
    offset += 2
  }

  const compressed = deflateSync(raw, { level: 9 })
  return bytesToBase64Url(compressed)
}

export function decodeChallenge(encoded: string): ChallengePayload {
  const clean = encoded.trim().replace(/^#/, '').replace(/^c=/, '')
  if (!clean) {
    throw new Error('Empty challenge token')
  }

  const compressed = base64UrlToBytes(clean)
  const raw = inflateSync(compressed)
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const td = new TextDecoder()
  let offset = 0

  const version = raw[offset++]
  if (version !== BINARY_VERSION_V1 && version !== BINARY_VERSION_V2) {
    throw new Error(`Unsupported challenge version: ${version}`)
  }

  const seed = view.getUint32(offset, false)
  offset += 4

  const cutoffTs = view.getUint32(offset, false)
  offset += 4

  const periodCode = raw[offset++]
  const period: LastfmPeriod = CODE_TO_PERIOD[periodCode] ?? 'weeks12'

  const nameLen = raw[offset++]
  const name = td.decode(raw.subarray(offset, offset + nameLen))
  offset += nameLen

  const userCount = raw[offset++]
  const users: string[] = []
  for (let i = 0; i < userCount; i++) {
    const uLen = raw[offset++]
    users.push(td.decode(raw.subarray(offset, offset + uLen)))
    offset += uLen
  }

  let categories: string[] | undefined
  if (version === BINARY_VERSION_V2) {
    const catCount = raw[offset++]
    categories = []
    for (let i = 0; i < catCount; i++) {
      const cLen = raw[offset++]
      categories.push(td.decode(raw.subarray(offset, offset + cLen)))
      offset += cLen
    }
  }

  const trackCount = view.getUint16(offset, false)
  offset += 2

  const tracks: CompactTrack[] = []
  for (let i = 0; i < trackCount; i++) {
    const hi = view.getUint16(offset, false)
    offset += 2
    const lo = view.getUint32(offset, false)
    offset += 4
    const id = hi * 0x100000000 + lo
    const genreMask = raw[offset++]
    const listenerMask = view.getUint16(offset, false)
    offset += 2
    tracks.push({ id, genreMask, listenerMask })
  }

  return {
    version: version === BINARY_VERSION_V2 ? 2 : 1,
    name: name || 'Scrobless Group',
    seed,
    period,
    cutoffTs,
    users,
    ...(categories !== undefined ? { categories } : {}),
    tracks,
  }
}

const SOURCE_TO_CODE: Record<LobbySourceKind, string> = {
  statsfm: 's',
  listenbrainz: 'b',
  artists: 'a',
  lastfm: 'l',
}

const CODE_TO_SOURCE: Record<string, LobbySourceKind> = {
  s: 'statsfm',
  b: 'listenbrainz',
  a: 'artists',
  l: 'lastfm',
}

/**
 * Encodes a compact config-only Live Lobby Link (`#l=...`) containing ONLY the lobby
 * configuration (source, usernames or artist names, name, historical cutoff, and PRNG seed)
 * — never track IDs — so URL length is independent of track count.
 */
export function encodeLiveLobby(config: LiveLobbyConfig): string {
  const source: LobbySourceKind = config.source ?? 'lastfm'
  const isV2 = config.version === 2 || source !== 'lastfm'

  if (isV2) {
    const maxUsers = source === 'artists' ? 200 : 16
    const compactV2 = {
      v: 2,
      t: SOURCE_TO_CODE[source] ?? 's',
      n: config.name.trim().slice(0, 80),
      s: config.seed >>> 0,
      c: Math.max(0, Math.floor(config.cutoffTs)),
      u: config.users.slice(0, maxUsers),
      ...(config.apiKey ? { k: config.apiKey.trim() } : {}),
    }
    const bytes = deflateSync(new TextEncoder().encode(JSON.stringify(compactV2)), { level: 9 })
    return bytesToBase64Url(bytes)
  }

  const compactV1 = {
    v: 1,
    n: config.name.trim().slice(0, 80),
    s: config.seed >>> 0,
    w: Math.max(1, Math.min(52, Math.floor(config.weeks))),
    c: Math.max(0, Math.floor(config.cutoffTs)),
    m: Math.max(10, Math.min(300, Math.floor(config.maxTracks))),
    u: config.users.slice(0, 16),
    ...(config.apiKey ? { k: config.apiKey.trim() } : {}),
  }
  const bytes = deflateSync(new TextEncoder().encode(JSON.stringify(compactV1)), { level: 9 })
  return bytesToBase64Url(bytes)
}

export function decodeLiveLobby(encoded: string): LiveLobbyConfig {
  const clean = encoded.trim().replace(/^#/, '').replace(/^l=/, '')
  if (!clean) throw new Error('Empty live lobby token')
  const raw = inflateSync(base64UrlToBytes(clean))
  const parsed = JSON.parse(new TextDecoder().decode(raw)) as {
    v: number
    t?: string
    n: string
    s: number
    w?: number
    c: number
    m?: number
    u: string[]
    k?: string
  }
  if ((parsed.v !== 1 && parsed.v !== 2) || !Array.isArray(parsed.u) || parsed.u.length === 0) {
    throw new Error('Invalid live lobby config')
  }
  if (parsed.v === 2) {
    const source: LobbySourceKind = (parsed.t && CODE_TO_SOURCE[parsed.t]) || 'statsfm'
    return {
      version: 2,
      source,
      name: parsed.n || parsed.u.slice(0, 3).join(', '),
      seed: parsed.s >>> 0,
      weeks: 12,
      cutoffTs: parsed.c || getLastCompletedWeekCutoffTs(),
      maxTracks: source === 'artists' ? 1000 : 120,
      users: parsed.u,
      apiKey: parsed.k,
    }
  }
  return {
    version: 1,
    name: parsed.n || parsed.u.join(' + '),
    seed: parsed.s >>> 0,
    weeks: parsed.w || 12,
    cutoffTs: parsed.c || getLastCompletedWeekCutoffTs(),
    maxTracks: parsed.m || 80,
    users: parsed.u,
    ...(parsed.k ? { apiKey: parsed.k } : {}),
  }
}

export function buildMagicUrl(payload: ChallengePayload, baseUrl?: string): string {
  const token = encodeChallenge(payload)
  const originAndPath =
    baseUrl ??
    (typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://scrobless.app/')
  return `${originAndPath}#${FROZEN_PREFIX}${token}`
}

export function buildLiveLobbyUrl(config: LiveLobbyConfig, baseUrl?: string): string {
  const token = encodeLiveLobby(config)
  const originAndPath =
    baseUrl ??
    (typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://scrobless.app/')
  return `${originAndPath}#${LIVE_PREFIX}${token}`
}

export type ParsedHash =
  | { kind: 'frozen'; token: string }
  | { kind: 'live'; token: string }
  | null

export function parseChallengeHash(hash: string): ParsedHash {
  const trimmed = hash.replace(/^#/, '').trim()
  if (trimmed.startsWith(FROZEN_PREFIX) && trimmed.length > FROZEN_PREFIX.length) {
    return { kind: 'frozen', token: trimmed.slice(FROZEN_PREFIX.length) }
  }
  if (trimmed.startsWith(LIVE_PREFIX) && trimmed.length > LIVE_PREFIX.length) {
    return { kind: 'live', token: trimmed.slice(LIVE_PREFIX.length) }
  }
  return null
}

/**
 * Stable short fingerprint identifying a challenge configuration for persistent browser storage.
 */
export const GLOBAL_CHALLENGE_FINGERPRINT = 'ch_global'

export function getChallengeFingerprint(payload: ChallengePayload): string {
  // Keep Global's fingerprint permanently stable across catalog expansions
  if (payload.users[0] === 'demo_pop' && payload.seed === 20261212) {
    return GLOBAL_CHALLENGE_FINGERPRINT
  }
  const sortedIds = payload.tracks
    .map((t) => `${t.id}:${t.genreMask}`)
    .sort()
    .join(',')
  const canonical = `${payload.seed}|${payload.cutoffTs}|${payload.users.join(',')}|${sortedIds}`
  return `ch_${fnv1a32(canonical).toString(36)}`
}

export function decodeListenerNames(listenerMask: number, users: readonly string[]): string[] {
  const matched: string[] = []
  for (let i = 0; i < users.length && i < 16; i++) {
    if ((listenerMask & (1 << i)) !== 0) {
      matched.push(users[i])
    }
  }
  return matched
}
