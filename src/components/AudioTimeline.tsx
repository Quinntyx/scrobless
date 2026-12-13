import { STAGE_DURATIONS, TOTAL_CLIP_SECONDS } from '../lib/genres'

interface AudioTimelineProps {
  unlockedSeconds: number
  currentTime: number
  onBarClick: () => void
}

/**
 * Visual percentages matching Songless's segmented bar proportions so the 0.1s and 0.5s
 * slivers remain crisp and visible at the left edge, scaling smoothly to 15 seconds.
 */
const VISUAL_BREAKPOINTS_PCT = [1.4, 4.2, 13.3, 45.0, 100.0]

function secondsToVisualPct(seconds: number): number {
  const clamped = Math.max(0, Math.min(TOTAL_CLIP_SECONDS, seconds))
  if (clamped === 0) return 0

  let prevSec = 0
  let prevPct = 0
  for (let i = 0; i < STAGE_DURATIONS.length; i++) {
    const stageSec = STAGE_DURATIONS[i]
    const stagePct = VISUAL_BREAKPOINTS_PCT[i]
    if (clamped <= stageSec) {
      const ratio = (clamped - prevSec) / Math.max(0.0001, stageSec - prevSec)
      return prevPct + ratio * (stagePct - prevPct)
    }
    prevSec = stageSec
    prevPct = stagePct
  }
  return 100
}

function formatSecondsLabel(seconds: number): string {
  if (seconds === 1) return '1 second'
  return `${seconds} seconds`
}

export function AudioTimeline({ unlockedSeconds, currentTime, onBarClick }: AudioTimelineProps) {
  const unlockedPct = secondsToVisualPct(unlockedSeconds)
  const progressPct = secondsToVisualPct(currentTime)

  // Keep the triangle caret pinned precisely on the boundary; align only the text label near edges
  const labelAlignClass =
    unlockedPct >= 88 ? ' align-right' : unlockedPct <= 10 ? ' align-left' : ''

  return (
    <div className="timeline-section">
      <div className="timeline-marker-row">
        <div className="timeline-caret-anchor" style={{ left: `${unlockedPct}%` }}>
          <span className={`timeline-marker-label${labelAlignClass}`}>
            {formatSecondsLabel(unlockedSeconds)}
          </span>
          <span className="timeline-marker-caret" />
        </div>
      </div>

      <div
        className="timeline-bar"
        role="button"
        tabIndex={0}
        aria-label={`Play ${formatSecondsLabel(unlockedSeconds)} snippet`}
        onClick={onBarClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onBarClick()
          }
        }}
      >
        <div className="timeline-unlocked" style={{ width: `${unlockedPct}%` }} />
        <div className="timeline-progress" style={{ width: `${progressPct}%` }} />
        {VISUAL_BREAKPOINTS_PCT.slice(0, -1).map((pct) => (
          <div key={pct} className="timeline-divider" style={{ left: `${pct}%` }} />
        ))}
      </div>
    </div>
  )
}
