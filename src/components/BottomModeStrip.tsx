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
  isStarterMix,
  onToggleMode,
  onOpenChallengeModal,
  onCopyMagicLink,
}: BottomModeStripProps) {
  const usersJoined = users.join(', ')
  const sameAsName = challengeName.trim().toLowerCase() === usersJoined.trim().toLowerCase()
  const caption = isStarterMix
    ? 'STARTER MIX · CLICK NEW GROUP TO ADD YOUR FRIENDS'
    : sameAsName || !usersJoined
      ? challengeName
      : `${challengeName} · ${usersJoined}`

  return (
    <section className="bottom-strip-section" aria-label="Game modes and challenge sharing">
      <div className="bottom-pills-row">
        <button
          type="button"
          className="bottom-pill-card"
          onClick={onOpenChallengeModal}
          title="Create a friend group"
        >
          New Group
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
          title="Copy invite link for friends"
        >
          Invite Link
        </button>
      </div>

      <div className="bottom-caption">{caption}</div>
    </section>
  )
}
