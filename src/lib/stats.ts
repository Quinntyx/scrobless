import type { DailyProgressMap, EndlessProgressEntry, RoundState } from '../types'

const DAILY_PREFIX = 'scrobless:daily:v1:'
const ENDLESS_PREFIX = 'scrobless:endless:v1:'

export interface GuessDistribution {
  1: number
  2: number
  3: number
  4: number
  5: number
  X: number
}

export interface PersonalStats {
  played: number
  won: number
  lost: number
  winRate: number
  averageGuesses: number | null
  distribution: GuessDistribution
  bestStreak: number
}

function emptyStats(): PersonalStats {
  return {
    played: 0,
    won: 0,
    lost: 0,
    winRate: 0,
    averageGuesses: null,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, X: 0 },
    bestStreak: 0,
  }
}

function recordRound(stats: PersonalStats, round: RoundState, totalWinGuesses: { sum: number }): void {
  if (!round || (round.outcome !== 'won' && round.outcome !== 'lost')) return
  stats.played += 1
  if (round.outcome === 'won') {
    stats.won += 1
    const tries = Math.max(1, Math.min(5, round.guesses.length)) as 1 | 2 | 3 | 4 | 5
    stats.distribution[tries] += 1
    totalWinGuesses.sum += tries
  } else {
    stats.lost += 1
    stats.distribution.X += 1
  }
}

/**
 * Computes personal gameplay statistics directly from browser localStorage across all
 * Daily and Unlimited/Endless rounds, optionally scoped to a single group fingerprint.
 */
export function computePersonalStats(filterFingerprint?: string): PersonalStats {
  const stats = emptyStats()
  if (typeof window === 'undefined' || !window.localStorage) return stats

  const totalWinGuesses = { sum: 0 }

  for (let i = 0; i < window.localStorage.length; i++) {
    const key = window.localStorage.key(i)
    if (!key) continue

    if (key.startsWith(DAILY_PREFIX)) {
      const fp = key.slice(DAILY_PREFIX.length)
      if (filterFingerprint && fp !== filterFingerprint) continue
      try {
        const map = JSON.parse(window.localStorage.getItem(key) || '{}') as DailyProgressMap
        for (const round of Object.values(map)) {
          recordRound(stats, round, totalWinGuesses)
        }
      } catch {
        // Ignore malformed entry
      }
      continue
    }

    if (key.startsWith(ENDLESS_PREFIX)) {
      const rest = key.slice(ENDLESS_PREFIX.length)
      const fp = rest.split(':')[0]
      if (filterFingerprint && fp !== filterFingerprint) continue
      try {
        const entry = JSON.parse(window.localStorage.getItem(key) || '{}') as EndlessProgressEntry
        if (entry.bestStreak && entry.bestStreak > stats.bestStreak) {
          stats.bestStreak = entry.bestStreak
        }
        if (entry.rounds && typeof entry.rounds === 'object') {
          for (const round of Object.values(entry.rounds)) {
            recordRound(stats, round, totalWinGuesses)
          }
        }
      } catch {
        // Ignore malformed entry
      }
    }
  }

  stats.winRate = stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : 0
  stats.averageGuesses =
    stats.won > 0 ? Number((totalWinGuesses.sum / stats.won).toFixed(1)) : null

  return stats
}
