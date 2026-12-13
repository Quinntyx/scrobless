import type { GenreKey, Track } from '../types'
import { matchesGenre } from './genres'

/**
 * 32-bit FNV-1a hash for deterministic string -> uint32 seeding.
 */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Mulberry32 deterministic PRNG returning values in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Deterministic Fisher-Yates shuffle that does not mutate the input array.
 */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const result = items.slice()
  const rng = mulberry32(seed)
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = result[i]
    result[i] = result[j]
    result[j] = tmp
  }
  return result
}

/**
 * Local calendar date formatted as YYYY-MM-DD.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Returns the last `count` local dates ending on `today`, oldest first.
 */
export function getRecentDateKeys(count: number, today: Date = new Date()): string[] {
  const keys: string[] = []
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  for (let offset = count - 1; offset >= 0; offset--) {
    const d = new Date(base.getTime())
    d.setDate(base.getDate() - offset)
    keys.push(getLocalDateKey(d))
  }
  return keys
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number; monthShort: string } {
  const [yStr, mStr, dStr] = dateKey.split('-')
  const year = Number(yStr)
  const month = Number(mStr)
  const day = Number(dStr)
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  return {
    year,
    month,
    day,
    monthShort: months[(month - 1 + 12) % 12] ?? 'DEC',
  }
}

/**
 * Returns HH:MM:SS remaining until local midnight.
 */
export function formatCountdownToMidnight(now: Date = new Date()): string {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0)
  const diffSec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000))
  const hh = String(Math.floor(diffSec / 3600)).padStart(2, '0')
  const mm = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0')
  const ss = String(diffSec % 60).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

/**
 * Picks a deterministic track for a given (challengeSeed, genre, dateKey, roundIndex).
 *
 * - roundIndex = 0 is the Daily Challenge song for `dateKey`.
 * - roundIndex = 1, 2, 3, ... are the synced Endless Mode rounds for `dateKey`.
 *
 * Because all players sort the pool canonically by track ID and seed the PRNG from
 * `(challengeSeed, genre, dateKey, cycle)`, every device playing the same magic link
 * on the same day plays the exact same Daily track AND the exact same Endless sequence,
 * without repeating within a full pass through the pool.
 */
export function pickTrackForDateAndRound(
  tracks: readonly Track[],
  challengeSeed: number,
  genre: GenreKey,
  dateKey: string,
  roundIndex: number,
): Track | null {
  const filtered = tracks
    .filter((t) => matchesGenre(t.genreMask, genre))
    .slice()
    .sort((a, b) => a.id - b.id)

  if (filtered.length === 0) return null

  const safeRound = Math.max(0, Math.floor(roundIndex))
  const cycle = Math.floor(safeRound / filtered.length)
  const offset = safeRound % filtered.length

  const seed = fnv1a32(`scrobless:v1|${challengeSeed}|${genre}|${dateKey}|cycle:${cycle}`)
  const order = seededShuffle(filtered, seed)
  return order[offset] ?? null
}

/**
 * Generates a fresh random 32-bit challenge seed when creating a new challenge.
 */
export function generateChallengeSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return buf[0] || 1337420
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0
}
