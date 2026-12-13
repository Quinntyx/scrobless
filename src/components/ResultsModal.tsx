import { useEffect, useRef } from 'react'
import { ArrowRight, Check, Copy, ExternalLink, Pause, Play, X } from 'lucide-react'
import type { CategoryTab, GameMode, GenreKey, RoundState, Track } from '../types'

interface ResultsModalProps {
  track: Track
  roundState: RoundState
  mode: GameMode
  genre: GenreKey
  tabs: readonly CategoryTab[]
  dateKey: string
  endlessRound: number
  challengeName: string
  isPlayingFull: boolean
  copied: boolean
  onToggleFullPreview: () => void
  onShare: () => void
  onNext: () => void
  onClose: () => void
}

export function ResultsModal({
  track,
  roundState,
  mode,
  genre,
  tabs,
  dateKey,
  endlessRound,
  challengeName,
  isPlayingFull,
  copied,
  onToggleFullPreview,
  onShare,
  onNext,
  onClose,
}: ResultsModalProps) {
  const won = roundState.outcome === 'won'
  const genreLabel = tabs.find((t) => t.key === genre)?.label ?? 'Top Hits'
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cardRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (e.key === 'Enter' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target instanceof HTMLElement ? e.target : null
        const tag = target?.tagName?.toLowerCase()
        const insideCard = Boolean(cardRef.current && target && cardRef.current.contains(target))
        if (insideCard && (tag === 'a' || (tag === 'button' && !target?.dataset.nextAction))) {
          return
        }
        e.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose, onNext])

  const showListeners =
    track.listeners.length > 0 &&
    !track.listeners[0].startsWith('demo_') &&
    !track.listeners.every((l) => track.artist.toLowerCase().includes(l.toLowerCase()))

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Round results" onClick={onClose}>
      <div
        ref={cardRef}
        tabIndex={-1}
        className="modal-card"
        style={{ maxWidth: 460, outline: 'none' }}
        onClick={(e) => e.stopPropagation()}
      >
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
          <div className="tag-row" style={{ marginBottom: 16 }}>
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

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`action-btn ${won ? 'primary' : 'danger'}`}
            onClick={onShare}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? 'Copied!' : 'Share Result'}
          </button>

          <button
            type="button"
            data-next-action="true"
            className="action-btn secondary"
            onClick={onNext}
          >
            Next <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}
