import { useCallback, useEffect, useRef, useState } from 'react'
import { Calendar, ChevronLeft, ChevronRight, Infinity as InfinityIcon } from 'lucide-react'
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
const ARROW_STEP = 3
const WHEEL_THRESHOLD_PX = 36
const WEEKDAY_HEADERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const
const FULL_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

function diffDateKeys(fromKey: string, toKey: string): number {
  const [y1, m1, d1] = fromKey.split('-').map(Number)
  const [y2, m2, d2] = toKey.split('-').map(Number)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

function formatDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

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
  const anchor = mode === 'endless' ? `endless:${selectedEndlessRound}` : `daily:${selectedDateKey}`
  const [scrollState, setScrollState] = useState<{ anchor: string; offset: number }>({
    anchor,
    offset: 0,
  })
  const [calendarState, setCalendarState] = useState<{
    open: boolean
    year: number
    month: number
  }>(() => {
    const parsed = parseDateKey(selectedDateKey)
    return { open: false, year: parsed.year, month: parsed.month }
  })

  const sectionRef = useRef<HTMLElement | null>(null)
  const stripRef = useRef<HTMLDivElement | null>(null)
  const wheelAccumRef = useRef(0)

  const maxDailyOffset = Math.max(0, diffDateKeys(selectedDateKey, todayKey))
  const minEndlessOffset = 1 - selectedEndlessRound

  const rawOffset = scrollState.anchor === anchor ? scrollState.offset : 0
  const effectiveOffset =
    mode === 'endless'
      ? Math.max(minEndlessOffset, rawOffset)
      : Math.min(maxDailyOffset, rawOffset)

  const shiftWindow = useCallback(
    (delta: number) => {
      setScrollState((prev) => {
        const base = prev.anchor === anchor ? prev.offset : 0
        const nextRaw = base + delta
        const clamped =
          mode === 'endless'
            ? Math.max(minEndlessOffset, nextRaw)
            : Math.min(maxDailyOffset, nextRaw)
        return { anchor, offset: clamped }
      })
    },
    [anchor, mode, minEndlessOffset, maxDailyOffset],
  )

  useEffect(() => {
    const el = stripRef.current
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      const primaryDelta = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (primaryDelta === 0) return
      e.preventDefault()

      wheelAccumRef.current += primaryDelta
      if (Math.abs(wheelAccumRef.current) >= WHEEL_THRESHOLD_PX) {
        const steps = Math.trunc(wheelAccumRef.current / WHEEL_THRESHOLD_PX)
        wheelAccumRef.current -= steps * WHEEL_THRESHOLD_PX
        shiftWindow(steps)
      }
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      wheelAccumRef.current = 0
    }
  }, [shiftWindow])

  const calendarOpen = mode === 'daily' && calendarState.open

  useEffect(() => {
    if (!calendarOpen) return

    const onPointerDown = (e: MouseEvent) => {
      if (sectionRef.current && !sectionRef.current.contains(e.target as Node)) {
        setCalendarState((prev) => ({ ...prev, open: false }))
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCalendarState((prev) => ({ ...prev, open: false }))
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [calendarOpen])

  if (mode === 'endless') {
    const viewCenterRound = selectedEndlessRound + effectiveOffset
    const canStepBack = viewCenterRound > 1
    const slots = CENTERED_OFFSETS.map((offset) => viewCenterRound + offset)

    return (
      <section ref={sectionRef} className="days-section" aria-label="Endless rounds">
        <div className="days-header-row">
          <span>ENDLESS</span>
          <span>
            STREAK <span className="countdown-time">{endlessProgress.streak}</span> · RESETS IN
            <span className="countdown-time">{countdown}</span>
          </span>
        </div>

        <div className="days-strip-layout">
          <div className="mode-badge-static" aria-hidden="true">
            <InfinityIcon size={15} />
          </div>

          <button
            type="button"
            className="days-nav-btn"
            aria-label="Scroll to earlier rounds"
            title="Earlier rounds"
            disabled={!canStepBack}
            onClick={() => shiftWindow(-ARROW_STEP)}
          >
            <ChevronLeft size={16} strokeWidth={2.25} />
          </button>

          <div ref={stripRef} className="days-circles-fade">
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
                  onClick={() => {
                    setScrollState({ anchor: `endless:${roundNum}`, offset: 0 })
                    onSelectEndlessRound(roundNum)
                  }}
                >
                  {roundNum}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            className="days-nav-btn"
            aria-label="Scroll to later rounds"
            title="Later rounds"
            onClick={() => shiftWindow(ARROW_STEP)}
          >
            <ChevronRight size={16} strokeWidth={2.25} />
          </button>

          <div className="days-right-balance" aria-hidden="true" />
        </div>
      </section>
    )
  }

  const viewCenterDate = offsetDateKey(selectedDateKey, effectiveOffset)
  const canStepForward = viewCenterDate < todayKey
  const { monthShort: viewMonthShort, year: viewYear, month: viewMonth } = parseDateKey(viewCenterDate)
  const dateSlots = CENTERED_OFFSETS.map((offset) => offsetDateKey(viewCenterDate, offset))

  const todayParsed = parseDateKey(todayKey)
  const canGoNextMonth =
    calendarState.year < todayParsed.year ||
    (calendarState.year === todayParsed.year && calendarState.month < todayParsed.month)

  const daysInCalMonth = new Date(calendarState.year, calendarState.month, 0).getDate()
  const firstWeekday = new Date(calendarState.year, calendarState.month - 1, 1).getDay()
  const isAlreadyCenteredOnToday = selectedDateKey === todayKey && effectiveOffset === 0

  const toggleCalendar = () => {
    setCalendarState((prev) =>
      prev.open
        ? { ...prev, open: false }
        : { open: true, year: viewYear, month: viewMonth },
    )
  }

  const shiftCalendarMonth = (delta: number) => {
    setCalendarState((prev) => {
      const dt = new Date(prev.year, prev.month - 1 + delta, 1)
      return { ...prev, year: dt.getFullYear(), month: dt.getMonth() + 1 }
    })
  }

  return (
    <section ref={sectionRef} className="days-section" aria-label="Play previous days">
      <div className="days-header-row">
        <span>PLAY PREVIOUS DAYS</span>
        <span>
          OR COME BACK IN <span className="countdown-time">{countdown}</span>
        </span>
      </div>

      <div className="days-strip-layout">
        <button
          type="button"
          className={`month-badge-btn${calendarOpen ? ' active' : ''}`}
          aria-label="Open calendar"
          aria-expanded={calendarOpen}
          aria-haspopup="dialog"
          title="Pick a date"
          onClick={toggleCalendar}
        >
          <Calendar size={12} />
          <span>{viewMonthShort}</span>
        </button>

        <button
          type="button"
          className="days-nav-btn"
          aria-label="Scroll to earlier days"
          title="Earlier days"
          onClick={() => shiftWindow(-ARROW_STEP)}
        >
          <ChevronLeft size={16} strokeWidth={2.25} />
        </button>

        <div ref={stripRef} className="days-circles-fade">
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
                  if (!isFuture) {
                    setScrollState({ anchor: `daily:${dateKey}`, offset: 0 })
                    onSelectDate(dateKey)
                  }
                }}
              >
                {day}
              </button>
            )
          })}
        </div>

        <button
          type="button"
          className="days-nav-btn"
          aria-label="Scroll to later days"
          title="Later days"
          disabled={!canStepForward}
          onClick={() => shiftWindow(ARROW_STEP)}
        >
          <ChevronRight size={16} strokeWidth={2.25} />
        </button>

        <div className="days-right-balance" aria-hidden="true" />

        {calendarOpen && (
          <div className="calendar-popover" role="dialog" aria-label="Pick a daily challenge date">
            <div className="calendar-popover-header">
              <button
                type="button"
                className="calendar-month-nav-btn"
                aria-label="Previous month"
                onClick={() => shiftCalendarMonth(-1)}
              >
                <ChevronLeft size={15} />
              </button>
              <span className="calendar-month-title">
                {FULL_MONTH_NAMES[calendarState.month - 1]} {calendarState.year}
              </span>
              <button
                type="button"
                className="calendar-month-nav-btn"
                aria-label="Next month"
                disabled={!canGoNextMonth}
                onClick={() => shiftCalendarMonth(1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>

            <div className="calendar-weekdays" aria-hidden="true">
              {WEEKDAY_HEADERS.map((label, idx) => (
                <span key={idx}>{label}</span>
              ))}
            </div>

            <div className="calendar-days-grid">
              {Array.from({ length: firstWeekday }, (_, idx) => (
                <span key={`pad-${idx}`} className="calendar-day-pad" aria-hidden="true" />
              ))}
              {Array.from({ length: daysInCalMonth }, (_, idx) => {
                const dayNum = idx + 1
                const dateKey = formatDateKey(calendarState.year, calendarState.month, dayNum)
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
                const todayClass = dateKey === todayKey ? ' today' : ''

                return (
                  <button
                    key={dateKey}
                    type="button"
                    disabled={isFuture}
                    className={`calendar-day-btn${statusClass}${selectedClass}${todayClass}`}
                    title={isFuture ? `${dateKey} (coming soon)` : `Play ${dateKey}`}
                    onClick={() => {
                      if (isFuture) return
                      setScrollState({ anchor: `daily:${dateKey}`, offset: 0 })
                      onSelectDate(dateKey)
                      setCalendarState((prev) => ({ ...prev, open: false }))
                    }}
                  >
                    {dayNum}
                  </button>
                )
              })}
            </div>

            <div className="calendar-popover-footer">
              <button
                type="button"
                className="calendar-today-btn"
                disabled={isAlreadyCenteredOnToday}
                onClick={() => {
                  setScrollState({ anchor: `daily:${todayKey}`, offset: 0 })
                  onSelectDate(todayKey)
                  setCalendarState((prev) => ({ ...prev, open: false }))
                }}
              >
                Jump to Today
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
