import { Calendar, Infinity as InfinityIcon } from 'lucide-react'
import type { DailyProgressMap, EndlessProgressEntry, GameMode, GenreKey } from '../types'
import { parseDateKey } from '../lib/prng'

interface PreviousDaysBarProps {
  mode: GameMode
  genre: GenreKey
  recentDateKeys: string[]
  selectedDateKey: string
  countdown: string
  dailyProgress: DailyProgressMap
  endlessProgress: EndlessProgressEntry
  selectedEndlessRound: number
  onSelectDate: (dateKey: string) => void
  onSelectEndlessRound: (round: number) => void
}

export function PreviousDaysBar({
  mode,
  genre,
  recentDateKeys,
  selectedDateKey,
  countdown,
  dailyProgress,
  endlessProgress,
  selectedEndlessRound,
  onSelectDate,
  onSelectEndlessRound,
}: PreviousDaysBarProps) {
  if (mode === 'endless') {
    // Show up to 8 synced round buttons centered around the player's current endless round
    const maxVisible = Math.max(8, endlessProgress.currentRound)
    const startRound = Math.max(1, maxVisible - 7)
    const roundNumbers = Array.from({ length: 8 }, (_, i) => startRound + i)

    return (
      <section className="days-section" aria-label="Synced endless rounds">
        <div className="days-header-row">
          <span>SYNCED ENDLESS ROUNDS</span>
          <span>
            STREAK <span className="countdown-time">{endlessProgress.streak}</span> · RESETS IN
            <span className="countdown-time">{countdown}</span>
          </span>
        </div>

        <div className="days-circles-row">
          <div className="month-badge-btn" title="Date-seeded synced endless mode">
            <InfinityIcon size={13} />
            <span>SYNC</span>
          </div>

          {roundNumbers.map((roundNum) => {
            const state = endlessProgress.rounds[roundNum]
            const statusClass =
              state?.outcome === 'won' ? ' won' : state?.outcome === 'lost' ? ' lost' : ''
            const selectedClass = roundNum === selectedEndlessRound ? ' selected' : ''
            return (
              <button
                key={roundNum}
                type="button"
                className={`day-circle-btn${statusClass}${selectedClass}`}
                title={`Endless Round #${roundNum}`}
                onClick={() => onSelectEndlessRound(roundNum)}
              >
                {roundNum}
              </button>
            )
          })}
        </div>
      </section>
    )
  }

  const { monthShort } = parseDateKey(selectedDateKey)

  return (
    <section className="days-section" aria-label="Play previous days">
      <div className="days-header-row">
        <span>PLAY PREVIOUS DAYS</span>
        <span>
          OR COME BACK IN <span className="countdown-time">{countdown}</span>
        </span>
      </div>

      <div className="days-circles-row">
        <div className="month-badge-btn" title="Current month">
          <Calendar size={12} />
          <span>{monthShort}</span>
        </div>

        {recentDateKeys.map((dateKey) => {
          const { day } = parseDateKey(dateKey)
          const round = dailyProgress[`${genre}:${dateKey}`]
          const statusClass =
            round?.outcome === 'won' ? ' won' : round?.outcome === 'lost' ? ' lost' : ''
          const selectedClass = dateKey === selectedDateKey ? ' selected' : ''

          return (
            <button
              key={dateKey}
              type="button"
              className={`day-circle-btn${statusClass}${selectedClass}`}
              title={`Daily challenge for ${dateKey}`}
              onClick={() => onSelectDate(dateKey)}
            >
              {day}
            </button>
          )
        })}
      </div>
    </section>
  )
}
