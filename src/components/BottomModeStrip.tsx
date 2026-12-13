import type { GameMode } from '../types'

interface BottomModeStripProps {
  mode: GameMode
  challengeName: string
  users: string[]
  trackCount: number
  isStarterMix: boolean
  onToggleMode: () => void
  onOpenChallengeModal: () => void
  onCopyMagicLink: () => void
}

export function BottomModeStrip({
  mode,
  challengeName,
  users,
  trackCount,
  isStarterMix,
  onToggleMode,
  onOpenChallengeModal,
  onCopyMagicLink,
}: BottomModeStripProps) {
  const caption = isStarterMix
    ? `STARTER MIX · ${trackCount} TRACKS · CLICK NEW CHALLENGE FOR YOUR LAST.FM GROUP`
    : `${challengeName} · ${users.join(', ')} · ${trackCount} TRACKS`

  return (
    <section className="bottom-strip-section" aria-label="Game modes and challenge sharing">
      <div className="bottom-pills-row">
        <button
          type="button"
          className="bottom-pill-card"
          onClick={onOpenChallengeModal}
          title="Create a Last.fm group challenge"
        >
          New Challenge
        </button>

        <button
          type="button"
          className="bottom-pill-card center"
          onClick={onToggleMode}
          title={mode === 'daily' ? 'Switch to synced Endless Mode' : 'Switch back to Daily Challenge'}
        >
          {mode === 'daily' ? 'Unlimited Mode' : 'Daily Challenge'}
        </button>

        <button
          type="button"
          className="bottom-pill-card"
          onClick={onCopyMagicLink}
          title="Copy shareable magic link for friends"
        >
          Magic Link
        </button>
      </div>

      <div className="bottom-caption">{caption}</div>
    </section>
  )
}
