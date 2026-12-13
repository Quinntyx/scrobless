import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Copy, Pause, Play, X } from 'lucide-react'
import type { GameMode, GenreKey, RoundState, Track } from '../types'
import { computePersonalStats } from '../lib/stats'
import { GuessDistributionCard } from './GuessDistributionCard'

interface ResultsModalProps {
  track: Track
  roundState: RoundState
  mode: GameMode
  genre: GenreKey
  dateKey: string
  endlessRound: number
  challengeName: string
  challengeFingerprint: string
  isPlayingFull: boolean
  currentTime: number
  copied: boolean
  onToggleFullPreview: () => void
  onShare: () => void
  onNextEndless?: () => void
  onClose: () => void
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const rem = String(s % 60).padStart(2, '0')
  return `${m}:${rem}`
}

export function ResultsModal({
  track,
  roundState,
  mode,
  challengeName,
  challengeFingerprint,
  isPlayingFull,
  currentTime,
  copied,
  onToggleFullPreview,
  onShare,
  onNextEndless,
  onClose,
}: ResultsModalProps) {
  const [scope, setScope] = useState<'group' | 'all'>('group')
  const won = roundState.outcome === 'won'

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const groupStats = useMemo(
    () => computePersonalStats(challengeFingerprint),
    [challengeFingerprint],
  )
  const allStats = useMemo(() => computePersonalStats(), [])
  const activeStats = scope === 'group' ? groupStats : allStats

  const solvedTries = won ? (Math.max(1, Math.min(5, roundState.guesses.length)) as 1 | 2 | 3 | 4 | 5) : 'X'
  const progressPct = Math.min(100, Math.round((currentTime / 30) * 100))

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Round results" onClick={onClose}>
      <div className="results-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className={`results-banner ${won ? 'won' : 'lost'}`}>
          <h2 className="results-banner-title">{won ? 'You Won!' : 'Out of Tries'}</h2>
          <button
            type="button"
            className="results-banner-close"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="results-body">
          <div className="results-eyebrow">THE SONG WAS</div>
          <div className="results-song-line">
            {track.title} - {track.artist}
          </div>

          {track.listeners.length > 0 &&
            !track.listeners[0].startsWith('demo_') &&
            !track.listeners.every((l) => track.artist.toLowerCase().includes(l.toLowerCase())) && (
            <div className="results-listeners">
              {track.listeners.map((u) => (
                <span key={u} className="tag-chip accent">
                  @{u}
                </span>
              ))}
            </div>
          )}

          <div className="results-scope-pills" role="tablist" aria-label="Stats scope">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'group'}
              className={`results-scope-pill${scope === 'group' ? ' active' : ''}`}
              onClick={() => setScope('group')}
            >
              This Group
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'all'}
              className={`results-scope-pill${scope === 'all' ? ' active' : ''}`}
              onClick={() => setScope('all')}
            >
              All Groups
            </button>
          </div>

          <div className="results-summary-box">
            <div className="results-stat-col">
              <div className="results-stat-label">Solved in</div>
              <div className="results-stat-value">{solvedTries}</div>
            </div>
            <div className="results-stat-divider" />
            <div className="results-stat-col">
              <div className="results-stat-label">Average</div>
              <div className="results-stat-value">
                {activeStats.averageGuesses !== null ? activeStats.averageGuesses.toFixed(1) : '—'}
              </div>
            </div>
            <div className="results-stat-divider" />
            <div className="results-stat-col">
              <div className="results-stat-label">Win %</div>
              <div className="results-stat-value">{activeStats.winRate}%</div>
            </div>
          </div>

          <GuessDistributionCard
            stats={activeStats}
            scopeLabel={scope === 'group' ? challengeName : 'All Groups'}
            highlightBucket={solvedTries}
          />

          <div className="results-audio-pill">
            <button
              type="button"
              className="results-audio-play"
              aria-label={isPlayingFull ? 'Pause full preview' : 'Play full 30s preview'}
              onClick={onToggleFullPreview}
            >
              {isPlayingFull ? <Pause size={15} /> : <Play size={15} style={{ marginLeft: 2 }} />}
            </button>
            <div className="results-audio-track">
              <div className="results-audio-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="results-audio-time">{formatSec(currentTime)} / 0:30</span>
            {track.artworkUrl && (
              <img src={track.artworkUrl} alt="" className="results-audio-thumb" />
            )}
          </div>

          <div className="results-actions-row">
            <button
              type="button"
              className={`action-btn ${won ? 'secondary' : 'danger'}`}
              onClick={onShare}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied!' : 'Share'}
            </button>

            {mode === 'endless' && onNextEndless ? (
              <button
                type="button"
                className={`action-btn ${won ? 'primary' : 'secondary'}`}
                onClick={onNextEndless}
              >
                Next <ArrowRight size={14} />
              </button>
            ) : (
              <button
                type="button"
                className={`action-btn ${won ? 'primary' : 'secondary'}`}
                onClick={onClose}
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
