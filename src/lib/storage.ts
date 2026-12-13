import type {
  DailyProgressMap,
  EndlessProgressEntry,
  GenreKey,
  JoinedLobby,
  RoundState,
} from '../types'

const DAILY_PREFIX = 'scrobless:daily:v1:'
const ENDLESS_PREFIX = 'scrobless:endless:v1:'
const LOBBIES_STORAGE_KEY = 'scrobless:joined-lobbies:v1'
const ACTIVE_LOBBY_KEY = 'scrobless:active-lobby:v1'
const API_KEY_STORAGE_KEY = 'scrobless:lastfm-api-key:v1'
const ENDLESS_COOKIE_NAME = 'scrobless_endless_sync'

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
