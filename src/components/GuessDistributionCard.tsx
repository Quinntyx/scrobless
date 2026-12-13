import type { PersonalStats } from '../lib/stats'

interface GuessDistributionCardProps {
  stats: PersonalStats
  scopeLabel: string
  highlightBucket?: 1 | 2 | 3 | 4 | 5 | 'X' | null
}

const BUCKETS: ReadonlyArray<1 | 2 | 3 | 4 | 5 | 'X'> = [1, 2, 3, 4, 5, 'X']

export function GuessDistributionCard({
  stats,
  scopeLabel,
  highlightBucket = null,
}: GuessDistributionCardProps) {
  const counts = BUCKETS.map((b) => stats.distribution[b])
  const maxCount = Math.max(1, ...counts)

  return (
    <div className="dist-card">
      <div className="dist-header">
        <span className="dist-title">Guess Distribution</span>
        <span className="dist-scope">{scopeLabel}</span>
      </div>

      <div className="dist-chart" role="img" aria-label={`Guess distribution for ${scopeLabel}`}>
        {BUCKETS.map((bucket) => {
          const count = stats.distribution[bucket]
          const pct = stats.played > 0 && count > 0 ? Math.max(10, Math.round((count / maxCount) * 100)) : 0
          const isHighlighted = highlightBucket === bucket
          const highlightClass = isHighlighted
            ? bucket === 'X'
              ? ' highlight-loss'
              : ' highlight-win'
            : ''

          return (
            <div key={String(bucket)} className="dist-row">
              <span className={`dist-label${isHighlighted ? ' active' : ''}`}>{bucket}</span>
              <div className="dist-bar-area">
                {count > 0 ? (
                  <div className={`dist-bar${highlightClass}`} style={{ width: `${pct}%` }}>
                    <span className="dist-bar-count">{count}</span>
                  </div>
                ) : (
                  <div className="dist-bar-empty">
                    <span className="dist-bar-zero">0</span>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div className="dist-footer">
        {stats.played === 0
          ? 'Finish a round to see your stats here.'
          : `${stats.played} played · ${stats.winRate}% solved${stats.bestStreak > 1 ? ` · ${stats.bestStreak} best streak` : ''}`}
      </div>
    </div>
  )
}
