import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Copy, ExternalLink, Pause, Play, X } from 'lucide-react'
import type { GameMode, GenreKey, RoundState, Track } from '../types'
import { GENRE_TABS } from '../lib/genres'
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

export function ResultsModal({
  track,
  roundState,
  mode,
  genre,
  dateKey,
  endlessRound,
  challengeName,
  challengeFingerprint,
  isPlayingFull,
  copied,
  onToggleFullPreview,
  onShare,
  onNextEndless,
  onClose,
}: ResultsModalProps) {
  const [scope, setScope] = useState<'group' | 'all'>('group')
  const won = roundState.outcome === 'won'
  const genreLabel = GENRE_TABS.find((t) => t.key === genre)?.label ?? 'Top Hits'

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

  const solvedTries = won
    ? (Math.max(1, Math.min(5, roundState.guesses.length)) as 1 | 2 | 3 | 4 | 5)
    : 'X'

  const showListeners =
    track.listeners.length > 0 &&
    !track.listeners[0].startsWith('demo_') &&
    !track.listeners.every((l) => track.artist.toLowerCase().includes(l.toLowerCase()))

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Round results" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ marginBottom: 6 }}>
          <h2 className="modal-title">
            {won ? `Got it in ${roundState.guesses.length}!` : 'Better luck next track'}
          </h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{ fontSize: '0.76rem', color: '#8b9197', marginBottom: 14 }}>
          {challengeName} · {genreLabel} ·{' '}
          {mode === 'daily' ? `Daily (${dateKey})` : `Endless #${endlessRound}`}
        </div>

        <div className="result-track-card">
          {track.artworkUrl ? (
            <img src={track.artworkUrl} alt={track.title} className="result-track-art" />
          ) : (
            <div className="result-track-art" />
          )}
          <div className="result-track-info">
            <div className="result-track-title">{track.title}</div>
            <div className="result-track-artist">{track.artist}</div>
            {track.album && <div className="result-track-album">{track.album}</div>}
          </div>
          <button
            type="button"
            className={`play-circle-btn${isPlayingFull ? ' playing' : ''}`}
            style={{ width: 42, height: 42, flexShrink: 0 }}
            aria-label={isPlayingFull ? 'Pause full preview' : 'Play full 30s preview'}
            onClick={onToggleFullPreview}
          >
            {isPlayingFull ? <Pause size={17} /> : <Play size={17} style={{ marginLeft: 2 }} />}
          </button>
        </div>

        {(showListeners || track.trackViewUrl) && (
          <div className="tag-row" style={{ marginBottom: 14 }}>
            {showListeners &&
              track.listeners.map((u) => (
                <span key={u} className="tag-chip accent">
                  @{u}
                </span>
              ))}
            {track.trackViewUrl && (
              <a
                href={track.trackViewUrl}
                target="_blank"
                rel="noreferrer"
                className="tag-chip"
                style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                Apple Music <ExternalLink size={11} />
              </a>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="results-scope-pills" style={{ marginBottom: 0 }} role="tablist" aria-label="Stats scope">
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
          <span style={{ fontSize: '0.76rem', color: '#9ba2a8', fontWeight: 600 }}>
            Avg {activeStats.averageGuesses !== null ? activeStats.averageGuesses.toFixed(1) : '—'} ·{' '}
            {activeStats.winRate}%
          </span>
        </div>

        <GuessDistributionCard
          stats={activeStats}
          scopeLabel={scope === 'group' ? challengeName : 'All Groups'}
          highlightBucket={solvedTries}
        />

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`action-btn ${won ? 'primary' : 'danger'}`}
            onClick={onShare}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied!' : 'Share Result'}
          </button>

          {mode === 'endless' && onNextEndless ? (
            <button type="button" className="action-btn secondary" onClick={onNextEndless}>
              Next <ArrowRight size={14} />
            </button>
          ) : (
            <button type="button" className="action-btn secondary" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
