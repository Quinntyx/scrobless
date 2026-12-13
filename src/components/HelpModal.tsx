import { useEffect } from 'react'
import { X } from 'lucide-react'

interface HelpModalProps {
  onClose: () => void
}

export function HelpModal({ onClose }: HelpModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="How to play" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">How to Play Scrobless</h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p style={{ fontSize: '0.86rem', color: '#cfd4d9', lineHeight: 1.55, marginTop: 0 }}>
          Guess the song from your group&apos;s music in <strong>5 tries</strong>. Each skip or wrong guess unlocks
          more of the clip: <strong>0.1s → 0.5s → 2s → 7s → 15s</strong>.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '14px 0' }}>
          <div className="guess-row green" style={{ height: 38, fontSize: '0.82rem' }}>
            Green — Exact song match
          </div>
          <div className="guess-row yellow" style={{ height: 38, fontSize: '0.82rem' }}>
            Yellow — At least 1 artist overlaps
          </div>
          <div className="guess-row red" style={{ height: 38, fontSize: '0.82rem' }}>
            Red — No hit
          </div>
          <div className="guess-row skipped" style={{ height: 38, fontSize: '0.82rem' }}>
            Gray — Skipped to hear more
          </div>
        </div>

        <p style={{ fontSize: '0.82rem', color: '#9ba2a8', lineHeight: 1.55, marginBottom: 12 }}>
          Click the <strong style={{ color: '#ffffff' }}>Group icon</strong> in the top-right to add your friends
          (via <strong style={{ color: '#ffffff' }}>stats.fm</strong>,{' '}
          <strong style={{ color: '#ffffff' }}>ListenBrainz</strong>, or favorite{' '}
          <strong style={{ color: '#ffffff' }}>artists</strong>) and share the invite link. Everyone in the group
          plays the exact same daily and endless songs.
        </p>

        <p style={{ fontSize: '0.76rem', color: '#8b9197', lineHeight: 1.5, marginBottom: 0 }}>
          <strong style={{ color: '#d0d5da' }}>Shortcuts:</strong>{' '}
          <kbd>Space</kbd> play/pause · <kbd>S</kbd> skip · <kbd>Tab</kbd> guess bar · <kbd>Enter</kbd> submit / next
        </p>
      </div>
    </div>
  )
}
