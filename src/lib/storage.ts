import { deflateSync, inflateSync } from 'fflate'
import type {
  DailyProgressMap,
  EndlessProgressEntry,
  GenreKey,
  JoinedLobby,
  RoundState,
} from '../types'
import { GLOBAL_CHALLENGE_FINGERPRINT } from './magicLink'

const DAILY_PREFIX = 'scrobless:daily:v1:'
const ENDLESS_PREFIX = 'scrobless:endless:v1:'
const LOBBIES_STORAGE_KEY = 'scrobless:joined-lobbies:v1'
const ACTIVE_LOBBY_KEY = 'scrobless:active-lobby:v1'
const API_KEY_STORAGE_KEY = 'scrobless:lastfm-api-key:v1'
const ENDLESS_COOKIE_NAME = 'scrobless_endless_sync'
const LEGACY_GLOBAL_FINGERPRINTS = ['ch_1v9cf5y', 'ch_1jeeder'] as const

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const prefix = `${encodeURIComponent(name)}=`
  const parts = document.cookie.split(';')
  for (const part of parts) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length))
      } catch {
        return null
      }
    }
  }
  return null
}

function setCookie(name: string, value: string, maxAgeDays = 30): void {
  if (typeof document === 'undefined') return
  const maxAge = maxAgeDays * 86400
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`
}

function readEndlessCookieMap(): Record<string, number> {
  const raw = getCookie(ENDLESS_COOKIE_NAME)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, number>
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

function writeEndlessCookieRound(fingerprint: string, genre: GenreKey, dateKey: string, round: number): void {
  const map = readEndlessCookieMap()
  const key = `${fingerprint}|${genre}|${dateKey}`
  map[key] = round
  const keys = Object.keys(map)
  if (keys.length > 24) {
    const trimmed: Record<string, number> = {}
    for (const k of keys.slice(keys.length - 24)) {
      trimmed[k] = map[k]
    }
    setCookie(ENDLESS_COOKIE_NAME, JSON.stringify(trimmed))
    return
  }
  setCookie(ENDLESS_COOKIE_NAME, JSON.stringify(map))
}

export function loadDailyProgress(fingerprint: string): DailyProgressMap {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(`${DAILY_PREFIX}${fingerprint}`)
    return raw ? (JSON.parse(raw) as DailyProgressMap) : {}
  } catch {
    return {}
  }
}

export function saveDailyRound(
  fingerprint: string,
  genre: GenreKey,
  dateKey: string,
  round: RoundState,
): DailyProgressMap {
  const map = loadDailyProgress(fingerprint)
  map[`${genre}:${dateKey}`] = round
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(`${DAILY_PREFIX}${fingerprint}`, JSON.stringify(map))
    } catch {
      // Ignore quota errors
    }
  }
  return map
}

export function loadEndlessProgress(
  fingerprint: string,
  genre: GenreKey,
  dateKey: string,
): EndlessProgressEntry {
  const storageKey = `${ENDLESS_PREFIX}${fingerprint}:${genre}:${dateKey}`
  const cookieKey = `${fingerprint}|${genre}|${dateKey}`
  const cookieRound = readEndlessCookieMap()[cookieKey]

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as EndlessProgressEntry
        const syncedRound = Math.max(1, parsed.currentRound || 1, cookieRound || 1)
        return {
          currentRound: syncedRound,
          rounds: parsed.rounds || {},
          streak: parsed.streak || 0,
          bestStreak: parsed.bestStreak || 0,
        }
      }
    } catch {
      // Fallback to cookie/default
    }
  }

  return {
    currentRound: Math.max(1, cookieRound || 1),
    rounds: {},
    streak: 0,
    bestStreak: 0,
  }
}

export function saveEndlessProgress(
  fingerprint: string,
  genre: GenreKey,
  dateKey: string,
  entry: EndlessProgressEntry,
): void {
  const storageKey = `${ENDLESS_PREFIX}${fingerprint}:${genre}:${dateKey}`
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(entry))
    } catch {
      // Ignore quota errors
    }
  }
  writeEndlessCookieRound(fingerprint, genre, dateKey, entry.currentRound)
}

export function loadJoinedLobbies(): JoinedLobby[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  try {
    const raw = window.localStorage.getItem(LOBBIES_STORAGE_KEY)
    return raw ? (JSON.parse(raw) as JoinedLobby[]) : []
  } catch {
    return []
  }
}

export function upsertJoinedLobby(lobby: JoinedLobby): JoinedLobby[] {
  const existing = loadJoinedLobbies()
  const idx = existing.findIndex((item) => item.id === lobby.id)
  let updated: JoinedLobby[]
  if (idx >= 0) {
    updated = existing.slice()
    updated[idx] = {
      ...existing[idx],
      ...lobby,
      joinedAt: existing[idx].joinedAt,
      lastPlayedAt: Date.now(),
    }
  } else {
    updated = [lobby, ...existing].slice(0, 24)
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(LOBBIES_STORAGE_KEY, JSON.stringify(updated))
    } catch {
      // Ignore quota errors
    }
  }
  return updated
}

export function removeJoinedLobby(lobbyId: string): JoinedLobby[] {
  const updated = loadJoinedLobbies().filter((item) => item.id !== lobbyId)
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(LOBBIES_STORAGE_KEY, JSON.stringify(updated))
    } catch {
      // Ignore quota errors
    }
  }
  return updated
}

export function loadActiveLobbyId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    return window.localStorage.getItem(ACTIVE_LOBBY_KEY)
  } catch {
    return null
  }
}

export function saveActiveLobbyId(lobbyId: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    if (lobbyId) {
      window.localStorage.setItem(ACTIVE_LOBBY_KEY, lobbyId)
    } else {
      window.localStorage.removeItem(ACTIVE_LOBBY_KEY)
    }
  } catch {
    // Ignore quota errors
  }
}

export function loadStoredLastfmApiKey(): string {
  const envKey = (import.meta.env.VITE_LASTFM_API_KEY as string | undefined) || ''
  if (typeof window === 'undefined' || !window.localStorage) return envKey
  try {
    return window.localStorage.getItem(API_KEY_STORAGE_KEY) || envKey
  } catch {
    return envKey
  }
}

export function saveStoredLastfmApiKey(apiKey: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    const trimmed = apiKey.trim()
    if (trimmed) {
      window.localStorage.setItem(API_KEY_STORAGE_KEY, trimmed)
    } else {
      window.localStorage.removeItem(API_KEY_STORAGE_KEY)
    }
  } catch {
    // Ignore quota errors
  }
}

function mergeDailyMaps(base: DailyProgressMap, incoming: DailyProgressMap): DailyProgressMap {
  const merged: DailyProgressMap = { ...base }
  for (const [k, round] of Object.entries(incoming)) {
    const prev = merged[k]
    if (!prev || (prev.outcome === 'playing' && round.outcome !== 'playing')) {
      merged[k] = round
    } else if (prev.outcome === 'playing' && round.outcome === 'playing' && round.guesses.length > prev.guesses.length) {
      merged[k] = round
    }
  }
  return merged
}

function mergeEndlessEntries(
  base: EndlessProgressEntry | null,
  incoming: EndlessProgressEntry,
): EndlessProgressEntry {
  if (!base) {
    return {
      currentRound: Math.max(1, incoming.currentRound || 1),
      rounds: { ...(incoming.rounds || {}) },
      streak: incoming.streak || 0,
      bestStreak: incoming.bestStreak || 0,
    }
  }
  const rounds: Record<number, RoundState> = { ...(base.rounds || {}) }
  for (const [rKey, round] of Object.entries(incoming.rounds || {})) {
    const num = Number(rKey)
    const prev = rounds[num]
    if (!prev || (prev.outcome === 'playing' && round.outcome !== 'playing')) {
      rounds[num] = round
    } else if (prev.outcome === 'playing' && round.outcome === 'playing' && round.guesses.length > prev.guesses.length) {
      rounds[num] = round
    }
  }
  return {
    currentRound: Math.max(1, base.currentRound || 1, incoming.currentRound || 1),
    rounds,
    streak: Math.max(base.streak || 0, incoming.streak || 0),
    bestStreak: Math.max(base.bestStreak || 0, incoming.bestStreak || 0),
  }
}

/**
 * Migrates any saved Global daily/endless progress from earlier catalog-hash fingerprints
 * into the permanent `ch_global` fingerprint so Global stats survive catalog expansions.
 */
export function migrateLegacyGlobalProgress(): void {
  if (typeof window === 'undefined' || !window.localStorage) return

  const keys: string[] = []
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i)
    if (k) keys.push(k)
  }

  for (const legacyFp of LEGACY_GLOBAL_FINGERPRINTS) {
    const legacyDailyKey = `${DAILY_PREFIX}${legacyFp}`
    const rawDaily = window.localStorage.getItem(legacyDailyKey)
    if (rawDaily) {
      try {
        const legacyMap = JSON.parse(rawDaily) as DailyProgressMap
        const targetKey = `${DAILY_PREFIX}${GLOBAL_CHALLENGE_FINGERPRINT}`
        const currentRaw = window.localStorage.getItem(targetKey)
        const currentMap = currentRaw ? (JSON.parse(currentRaw) as DailyProgressMap) : {}
        window.localStorage.setItem(targetKey, JSON.stringify(mergeDailyMaps(currentMap, legacyMap)))
        window.localStorage.removeItem(legacyDailyKey)
      } catch {
        // Ignore malformed legacy entry
      }
    }

    const legacyEndlessPrefix = `${ENDLESS_PREFIX}${legacyFp}:`
    for (const k of keys) {
      if (!k.startsWith(legacyEndlessPrefix)) continue
      const suffix = k.slice(legacyEndlessPrefix.length)
      const targetKey = `${ENDLESS_PREFIX}${GLOBAL_CHALLENGE_FINGERPRINT}:${suffix}`
      try {
        const legacyEntry = JSON.parse(window.localStorage.getItem(k) || 'null') as EndlessProgressEntry | null
        if (!legacyEntry) continue
        const currentRaw = window.localStorage.getItem(targetKey)
        const currentEntry = currentRaw ? (JSON.parse(currentRaw) as EndlessProgressEntry) : null
        window.localStorage.setItem(targetKey, JSON.stringify(mergeEndlessEntries(currentEntry, legacyEntry)))
        window.localStorage.removeItem(k)
      } catch {
        // Ignore malformed legacy entry
      }
    }
  }
}

interface ExportedUserDataV1 {
  v: 1
  lobbies: JoinedLobby[]
  activeLobbyId: string | null
  daily: Record<string, DailyProgressMap>
  endless: Record<string, EndlessProgressEntry>
}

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

export function hasTransferableUserData(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false
  if (loadJoinedLobbies().length > 0) return true
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i)
    if (k && (k.startsWith(DAILY_PREFIX) || k.startsWith(ENDLESS_PREFIX))) {
      return true
    }
  }
  return false
}

/**
 * Exports all user lobbies, daily progress, and endless stats (excluding throwaway iTunes caches)
 * as a compressed base64url token suitable for `#import=<token>` cross-origin or cross-device sync.
 */
export function exportUserDataToken(): string {
  migrateLegacyGlobalProgress()
  const payload: ExportedUserDataV1 = {
    v: 1,
    lobbies: loadJoinedLobbies(),
    activeLobbyId: loadActiveLobbyId(),
    daily: {},
    endless: {},
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i)
      if (!k) continue
      if (k.startsWith(DAILY_PREFIX)) {
        try {
          const parsed = JSON.parse(window.localStorage.getItem(k) || 'null') as DailyProgressMap | null
          if (parsed && Object.keys(parsed).length > 0) {
            payload.daily[k.slice(DAILY_PREFIX.length)] = parsed
          }
        } catch {
          // Skip invalid entry
        }
      } else if (k.startsWith(ENDLESS_PREFIX)) {
        try {
          const parsed = JSON.parse(window.localStorage.getItem(k) || 'null') as EndlessProgressEntry | null
          if (parsed && Object.keys(parsed.rounds || {}).length > 0) {
            payload.endless[k.slice(ENDLESS_PREFIX.length)] = parsed
          }
        } catch {
          // Skip invalid entry
        }
      }
    }
  }

  const raw = new TextEncoder().encode(JSON.stringify(payload))
  return bytesToBase64Url(deflateSync(raw, { level: 9 }))
}

/**
 * Merges a compressed `#import=<token>` payload non-destructively into localStorage.
 */
export function importUserDataToken(token: string): { lobbiesAdded: number; gamesRestored: number } {
  const clean = token.trim().replace(/^#/, '').replace(/^import=/, '')
  if (!clean) throw new Error('Empty transfer token')

  const inflated = inflateSync(base64UrlToBytes(clean))
  const parsed = JSON.parse(new TextDecoder().decode(inflated)) as Partial<ExportedUserDataV1>
  if (!parsed || parsed.v !== 1) {
    throw new Error('Unsupported transfer payload')
  }

  let lobbiesAdded = 0
  let gamesRestored = 0

  // Merge lobbies non-destructively (keep any lobbies already on this domain)
  const existingLobbies = loadJoinedLobbies()
  const existingIds = new Set(existingLobbies.map((l) => l.id))
  for (const lobby of parsed.lobbies ?? []) {
    if (!lobby?.id || !lobby?.name) continue
    if (!existingIds.has(lobby.id)) {
      upsertJoinedLobby(lobby)
      existingIds.add(lobby.id)
      lobbiesAdded++
    }
  }

  if (typeof window !== 'undefined' && window.localStorage) {
    for (const [fp, map] of Object.entries(parsed.daily ?? {})) {
      const targetKey = `${DAILY_PREFIX}${fp}`
      let current: DailyProgressMap = {}
      try {
        current = JSON.parse(window.localStorage.getItem(targetKey) || '{}') as DailyProgressMap
      } catch {
        current = {}
      }
      const merged = mergeDailyMaps(current, map)
      gamesRestored += Object.keys(map).length
      try {
        window.localStorage.setItem(targetKey, JSON.stringify(merged))
      } catch {
        // Ignore quota errors
      }
    }

    for (const [suffix, entry] of Object.entries(parsed.endless ?? {})) {
      const targetKey = `${ENDLESS_PREFIX}${suffix}`
      let current: EndlessProgressEntry | null = null
      try {
        const raw = window.localStorage.getItem(targetKey)
        current = raw ? (JSON.parse(raw) as EndlessProgressEntry) : null
      } catch {
        current = null
      }
      const merged = mergeEndlessEntries(current, entry)
      gamesRestored += Object.keys(entry.rounds || {}).length
      try {
        window.localStorage.setItem(targetKey, JSON.stringify(merged))
      } catch {
        // Ignore quota errors
      }
    }
  }

  if (parsed.activeLobbyId && !loadActiveLobbyId()) {
    saveActiveLobbyId(parsed.activeLobbyId)
  }

  migrateLegacyGlobalProgress()
  return { lobbiesAdded, gamesRestored }
}
