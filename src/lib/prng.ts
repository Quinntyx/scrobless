import type { CategoryTab, GenreKey, Track } from '../types'
import { GENRE_TABS, matchesGenre } from './genres'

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
 * Computes a fresh deterministic seed directly for a given `(challengeSeed, genre, dateKey, cycle)`.
 */
export function getCycleSeed(
  challengeSeed: number,
  genre: GenreKey,
  dateKey: string,
  cycle: number,
): number {
  return fnv1a32(`scrobless:v2|${challengeSeed}|${genre}|${dateKey}|cycle:${cycle}`)
}

/**
 * Computes a deterministic O(1) permutation of `index` in `[0, length - 1]` using a
 * 4-round cycle-walking Feistel network keyed by `seed`.
 *
 * Jumping directly to game #500 (or #100,000) runs in O(1) time without discarding
 * previous PRNG outputs or shuffling the full pool, while still guaranteeing every
 * track in the pool plays exactly once per full cycle with no repeats.
 */
export function feistelPermute(index: number, length: number, seed: number): number {
  if (length <= 1) return 0

  const bits = Math.max(2, Math.ceil(Math.log2(length)))
  const halfBits = Math.ceil(bits / 2)
  const halfMask = (1 << halfBits) - 1

  let x = ((index % length) + length) % length
  do {
    let left = (x >>> halfBits) & halfMask
    let right = x & halfMask
    for (let round = 0; round < 4; round++) {
      // Mix round, seed, and right half with avalanche multiplication
      let h = (right ^ seed ^ Math.imul(round + 1, 0x9e3779b1)) >>> 0
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
      const f = ((h ^ (h >>> 16)) >>> 0) & halfMask
      const nextLeft = right
      const nextRight = (left ^ f) & halfMask
      left = nextLeft
      right = nextRight
    }
    x = (left << halfBits) | right
  } while (x >= length)

  return x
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
 * Shifts a YYYY-MM-DD local date key by `deltaDays` (positive or negative).
 */
export function offsetDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const dt = new Date(y, m - 1, d + deltaDays)
  return getLocalDateKey(dt)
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
 * Picks a deterministic track in O(1) time for a given `(challengeSeed, genre, dateKey, roundIndex)`.
 *
 * - `roundIndex = 0` is the Daily Challenge song for `dateKey`.
 * - `roundIndex = 1, 2, 3, ...` are the synced Endless Mode rounds for `dateKey`.
 *
 * Uses a split-half keyed Feistel permutation per cycle:
 * - Cycle 0 plays a uniform Feistel permutation of `[0 .. N - 1]` (the day's base order).
 * - Cycle `c >= 1` independently permutes the first half `[0 .. M - 1]` and second half
 *   `[M .. N - 1]` (`M = floor(N / 2)`) of that base order.
 *
 * This stays strictly O(1) for any round index (e.g. #500 or #100,000), guarantees every track
 * plays exactly once per full cycle, and mathematically guarantees a minimum cooldown gap of
 * at least `floor(N / 2) + 1` rounds before any song can repeat across cycle boundaries.
 */
export function pickTrackForDateAndRound(
  tracks: readonly Track[],
  challengeSeed: number,
  genre: GenreKey,
  dateKey: string,
  roundIndex: number,
  tabs: readonly CategoryTab[] = GENRE_TABS,
): Track | null {
  const filtered = tracks
    .filter((t) => matchesGenre(t.genreMask, genre, tabs))
    .slice()
    .sort((a, b) => a.id - b.id)

  const n = filtered.length
  if (n === 0) return null
  if (n === 1) return filtered[0] ?? null

  const safeRound = Math.max(0, Math.floor(roundIndex))
  const cycle = Math.floor(safeRound / n)
  const offset = safeRound % n

  const baseSeed = getCycleSeed(challengeSeed, genre, dateKey, 0)
  if (cycle === 0) {
    const permutedIndex = feistelPermute(offset, n, baseSeed)
    return filtered[permutedIndex] ?? null
  }

  const half = Math.floor(n / 2)
  const cycleSeed = getCycleSeed(challengeSeed, genre, dateKey, cycle)
  const basePos =
    offset < half
      ? feistelPermute(offset, half, (cycleSeed ^ 0xa5a5a5a5) >>> 0)
      : half + feistelPermute(offset - half, n - half, (cycleSeed ^ 0x5a5a5a5a) >>> 0)

  const permutedIndex = feistelPermute(basePos, n, baseSeed)
  return filtered[permutedIndex] ?? null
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
