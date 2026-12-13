import { Calendar, Infinity as InfinityIcon } from 'lucide-react'
import type { DailyProgressMap, EndlessProgressEntry, GameMode, GenreKey } from '../types'
import { offsetDateKey, parseDateKey } from '../lib/prng'

interface PreviousDaysBarProps {
  mode: GameMode
  genre: GenreKey
  todayKey: string
  selectedDateKey: string
  countdown: string
  dailyProgress: DailyProgressMap
  endlessProgress: EndlessProgressEntry
  selectedEndlessRound: number
  onSelectDate: (dateKey: string) => void
  onSelectEndlessRound: (round: number) => void
}

const CENTERED_OFFSETS = [-3, -2, -1, 0, 1, 2, 3] as const

export function PreviousDaysBar({
  mode,
  genre,
  todayKey,
  selectedDateKey,
  countdown,
  dailyProgress,
  endlessProgress,
  selectedEndlessRound,
  onSelectDate,
  onSelectEndlessRound,
}: PreviousDaysBarProps) {
  if (mode === 'endless') {
    const slots = CENTERED_OFFSETS.map((offset) => selectedEndlessRound + offset)

    return (
      <section className="days-section" aria-label="Endless rounds">
        <div className="days-header-row">
          <span>ENDLESS</span>
          <span>
            STREAK <span className="countdown-time">{endlessProgress.streak}</span> · RESETS IN
            <span className="countdown-time">{countdown}</span>
          </span>
        </div>

        <div className="days-strip-layout">
          <div className="month-badge-btn" title="Unlimited mode">
            <InfinityIcon size={15} />
          </div>

          <div className="days-circles-fade">
            {slots.map((roundNum, idx) => {
              if (roundNum < 1) {
                return <div key={`empty-${idx}`} className="day-circle-spacer" aria-hidden="true" />
              }

              const state = endlessProgress.rounds[roundNum]
              const statusClass =
                state?.outcome === 'won'
                  ? ' won'
                  : state?.outcome === 'lost'
                    ? ' lost'
                    : roundNum > endlessProgress.currentRound
                      ? ' upcoming'
                      : ''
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

          <div className="days-right-balance" aria-hidden="true" />
        </div>
      </section>
    )
  }

  const { monthShort } = parseDateKey(selectedDateKey)
  const dateSlots = CENTERED_OFFSETS.map((offset) => offsetDateKey(selectedDateKey, offset))

  return (
    <section className="days-section" aria-label="Play previous days">
      <div className="days-header-row">
        <span>PLAY PREVIOUS DAYS</span>
        <span>
          OR COME BACK IN <span className="countdown-time">{countdown}</span>
        </span>
      </div>

      <div className="days-strip-layout">
        <button
          type="button"
          className="month-badge-btn"
          title="Jump to today"
          onClick={() => onSelectDate(todayKey)}
        >
          <Calendar size={12} />
          <span>{monthShort}</span>
        </button>

        <div className="days-circles-fade">
          {dateSlots.map((dateKey) => {
            const { day } = parseDateKey(dateKey)
            const isFuture = dateKey > todayKey
            const round = dailyProgress[`${genre}:${dateKey}`]
            const statusClass = isFuture
              ? ' future'
              : round?.outcome === 'won'
                ? ' won'
                : round?.outcome === 'lost'
                  ? ' lost'
                  : ''
            const selectedClass = dateKey === selectedDateKey ? ' selected' : ''

            return (
              <button
                key={dateKey}
                type="button"
                disabled={isFuture}
                className={`day-circle-btn${statusClass}${selectedClass}`}
                title={isFuture ? `${dateKey} (coming soon)` : `Daily challenge for ${dateKey}`}
                onClick={() => {
                  if (!isFuture) onSelectDate(dateKey)
                }}
              >
                {day}
              </button>
            )
          })}
        </div>

        <div className="days-right-balance" aria-hidden="true" />
      </div>
    </section>
  )
}
