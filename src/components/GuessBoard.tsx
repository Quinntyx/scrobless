import type { GuessEntry, RoundOutcome } from '../types'
import { MAX_ATTEMPTS } from '../lib/genres'

interface GuessBoardProps {
  guesses: GuessEntry[]
  outcome: RoundOutcome
}

export function GuessBoard({ guesses, outcome }: GuessBoardProps) {
  const slots = Array.from({ length: MAX_ATTEMPTS }, (_, idx) => guesses[idx] ?? null)

  return (
    <section className="guess-board" aria-label="Guesses">
      {slots.map((entry, idx) => {
        if (!entry) {
          const isActive = outcome === 'playing' && idx === guesses.length
          return (
            <div key={idx} className={`guess-row empty${isActive ? ' active-slot' : ''}`} aria-label={`Guess ${idx + 1} empty`}>
              <span className="guess-row-text" />
            </div>
          )
        }

        const tooltip =
          entry.status === 'yellow'
            ? 'Artist overlap with the target track'
            : entry.status === 'green'
              ? 'Correct track!'
              : entry.status === 'red'
                ? 'No match'
                : 'Skipped'

        return (
          <div key={idx} className={`guess-row ${entry.status}`} title={tooltip}>
            <span className="guess-row-text">{entry.label}</span>
          </div>
        )
      })}
    </section>
  )
}
