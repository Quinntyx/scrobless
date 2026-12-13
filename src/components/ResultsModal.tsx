import { ArrowRight, Check, Copy, ExternalLink, Pause, Play, X } from 'lucide-react'
import type { GameMode, GenreKey, RoundState, Track } from '../types'
import { GENRE_TABS, genreMaskToLabels } from '../lib/genres'

interface ResultsModalProps {
  track: Track
  roundState: RoundState
  mode: GameMode
  genre: GenreKey
  dateKey: string
  endlessRound: number
  challengeName: string
  isPlayingFull: boolean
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
  isPlayingFull,
  copied,
  onToggleFullPreview,
  onShare,
  onNextEndless,
  onClose,
}: ResultsModalProps) {
  const genreLabel = GENRE_TABS.find((t) => t.key === genre)?.label ?? 'Top Hits'
  const genreBadges = genreMaskToLabels(track.genreMask)
  const won = roundState.outcome === 'won'

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Round results" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {won
              ? `Got it in ${roundState.guesses.length}!`
              : 'Better luck next track'}
          </h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div style={{ fontSize: '0.76rem', color: '#8b9197', marginBottom: 12 }}>
          {challengeName} · {genreLabel} ·{' '}
          {mode === 'daily' ? `Daily (${dateKey})` : `Synced Endless #${endlessRound} (${dateKey})`}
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

        {track.listeners.length > 0 && !track.listeners[0].startsWith('demo_') && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: '0.72rem', color: '#8b9197', marginBottom: 6, fontWeight: 600 }}>
              SCROBBLED BY IN YOUR GROUP
            </div>
            <div className="tag-row">
              {track.listeners.map((u) => (
                <span key={u} className="tag-chip accent">
                  @{u}
                </span>
              ))}
            </div>
          </div>
        )}

        {genreBadges.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div className="tag-row">
              {genreBadges.map((lbl) => (
                <span key={lbl} className="tag-chip">
                  {lbl}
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
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="action-btn primary" onClick={onShare}>
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied!' : 'Share Result'}
          </button>

          {mode === 'endless' && onNextEndless ? (
            <button type="button" className="action-btn secondary" onClick={onNextEndless}>
              Next Track <ArrowRight size={14} />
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
