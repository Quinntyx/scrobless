import { X } from 'lucide-react'

interface HelpModalProps {
  onClose: () => void
}

export function HelpModal({ onClose }: HelpModalProps) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="How to play" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">How to Play Scrobless</h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <p style={{ fontSize: '0.86rem', color: '#cfd4d9', lineHeight: 1.55, marginTop: 0 }}>
          Guess the song from your Last.fm friend group&apos;s scrobble history in <strong>5 tries</strong>.
          Each skip or wrong guess unlocks more of the intro: <strong>0.1s → 0.5s → 2s → 7s → 15s</strong>.
        </p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '14px 0' }}>
          <div className="guess-row green" style={{ height: 38, fontSize: '0.82rem' }}>
            Green — Exact song match!
          </div>
          <div className="guess-row yellow" style={{ height: 38, fontSize: '0.82rem' }}>
            Yellow — At least 1 artist overlaps with the real track
          </div>
          <div className="guess-row red" style={{ height: 38, fontSize: '0.82rem' }}>
            Red — No hit
          </div>
          <div className="guess-row skipped" style={{ height: 38, fontSize: '0.82rem' }}>
            Gray — Skipped to hear more of the track
          </div>
        </div>

        <div style={{ fontSize: '0.82rem', color: '#9ba2a8', lineHeight: 1.55 }}>
          <strong style={{ color: '#ffffff' }}>Playing together with friends (no server):</strong>
          <ul style={{ paddingLeft: 18, margin: '6px 0 0' }}>
            <li>
              Click the <strong>Group icon</strong> in the top-right to paste your group&apos;s Last.fm accounts.
            </li>
            <li>
              Scrobless aggregates strictly <strong>completed historical weeks</strong> (before last Sunday UTC) and
              packs the lobby into a one-time <strong>Magic Join Link</strong>.
            </li>
            <li>
              Opening a join link saves that lobby into your browser and redirects you to the clean home page, so
              every day you can just open Scrobless and click through all the lobbies you&apos;ve joined.
            </li>
            <li>
              Both <strong>Daily Challenge</strong> and <strong>Unlimited Mode</strong> are seeded by the current
              date and saved locally, so everyone in the same lobby plays the exact same sequence of songs.
            </li>
          </ul>
        </div>
      </div>
    </div>
  )
}
