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
 * Returns the O(1) cycle rotation shift for `cycle` so that the first track of `cycle`
 * does not repeat the last track of `cycle - 1` (preventing back-to-back repeats across
 * cycle boundaries). Cycle 0 always uses shift 0.
 */
function getCycleBoundaryShift(
  challengeSeed: number,
  genre: GenreKey,
  dateKey: string,
  cycle: number,
  length: number,
  depth = 0,
): number {
  if (cycle <= 0 || length < 2 || depth >= 8) return 0

  const prevSeed = getCycleSeed(challengeSeed, genre, dateKey, cycle - 1)
  const prevShift = getCycleBoundaryShift(challengeSeed, genre, dateKey, cycle - 1, length, depth + 1)
  const prevLast = feistelPermute((length - 1 + prevShift) % length, length, prevSeed)

  const curSeed = getCycleSeed(challengeSeed, genre, dateKey, cycle)
  if (feistelPermute(0, length, curSeed) !== prevLast) return 0
  return 1
}

/**
 * Picks a deterministic track in O(1) time for a given `(challengeSeed, genre, dateKey, roundIndex)`.
 *
 * - `roundIndex = 0` is the Daily Challenge song for `dateKey`.
 * - `roundIndex = 1, 2, 3, ...` are the synced Endless Mode rounds for `dateKey`.
 *
 * Uses a keyed Feistel permutation per cycle so jumping straight to game #500 computes
 * directly from `(dateKey, roundIndex)` without stepping through rounds 0..499 or shuffling
 * the full array, while preventing duplicate tracks within each full cycle and avoiding
 * back-to-back repeats across cycle boundaries.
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

  if (filtered.length === 0) return null

  const safeRound = Math.max(0, Math.floor(roundIndex))
  const cycle = Math.floor(safeRound / filtered.length)
  const offset = safeRound % filtered.length

  const seed = getCycleSeed(challengeSeed, genre, dateKey, cycle)
  const shift = getCycleBoundaryShift(challengeSeed, genre, dateKey, cycle, filtered.length)
  const permutedIndex = feistelPermute((offset + shift) % filtered.length, filtered.length, seed)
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
