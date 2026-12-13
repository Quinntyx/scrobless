import { Check, Copy, Plus, RotateCcw, Trash2, Users, X } from 'lucide-react'
import type { ChallengePayload, JoinedLobby } from '../types'
import { formatCutoffDate } from '../lib/magicLink'

interface MenuDrawerProps {
  currentChallenge: ChallengePayload
  activeLobbyId: string | null
  joinedLobbies: JoinedLobby[]
  copiedLink: boolean
  onClose: () => void
  onOpenChallengeModal: () => void
  onCopyMagicLink: () => void
  onSelectLobby: (lobby: JoinedLobby) => void
  onRemoveLobby: (lobbyId: string) => void
  onLoadStarterMix: () => void
}

export function MenuDrawer({
  currentChallenge,
  activeLobbyId,
  joinedLobbies,
  copiedLink,
  onClose,
  onOpenChallengeModal,
  onCopyMagicLink,
  onSelectLobby,
  onRemoveLobby,
  onLoadStarterMix,
}: MenuDrawerProps) {
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer-panel" aria-label="Scrobless menu" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ marginBottom: 4 }}>
          <strong style={{ fontSize: '1.15rem', fontWeight: 900, letterSpacing: '-0.04em' }}>Scrobless</strong>
          <button type="button" className="modal-close-btn" aria-label="Close menu" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div>
          <div className="drawer-section-title">Active Lobby</div>
          <div
            style={{
              background: '#141618',
              border: '1px solid #2b2f32',
              borderRadius: 8,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{currentChallenge.name}</div>
            <div style={{ fontSize: '0.75rem', color: '#8b9197' }}>
              {currentChallenge.tracks.length} tracks · Cutoff {formatCutoffDate(currentChallenge.cutoffTs)}
            </div>
            {currentChallenge.users.length > 0 && (
              <div className="tag-row">
                {currentChallenge.users.map((u) => (
                  <span key={u} className="tag-chip">
                    @{u}
                  </span>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <button
                type="button"
                className="action-btn primary"
                style={{ height: 34, fontSize: '0.78rem' }}
                onClick={onCopyMagicLink}
              >
                {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                {copiedLink ? 'Copied Join Link!' : 'Copy Lobby Join Link'}
              </button>
            </div>
          </div>
        </div>

        <div>
          <button
            type="button"
            className="action-btn secondary"
            style={{ width: '100%', height: 38, marginBottom: 8 }}
            onClick={() => {
              onClose()
              onOpenChallengeModal()
            }}
          >
            <Plus size={14} /> Create New Lobby
          </button>
          <button
            type="button"
            className="action-btn secondary"
            style={{ width: '100%', height: 36, fontSize: '0.78rem' }}
            onClick={() => {
              onLoadStarterMix()
              onClose()
            }}
          >
            <RotateCcw size={13} /> Play Starter Mix
          </button>
        </div>

        <div>
          <div className="drawer-section-title">Your Joined Lobbies ({joinedLobbies.length})</div>
          {joinedLobbies.length === 0 ? (
            <div style={{ fontSize: '0.78rem', color: '#8b9197', lineHeight: 1.45 }}>
              Open a friend&apos;s join link or create a lobby to save it here. Once joined, you can open
              Scrobless directly each day and click through all your lobbies.
            </div>
          ) : (
            joinedLobbies.map((item) => (
              <div key={item.id} className="drawer-lobby-row">
                <button
                  type="button"
                  className={`drawer-item-btn${item.id === activeLobbyId ? ' active' : ''}`}
                  style={{ marginBottom: 0, flex: 1 }}
                  onClick={() => {
                    onSelectLobby(item)
                    onClose()
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Users size={13} /> {item.name}
                  </span>
                  <span style={{ fontSize: '0.72rem', color: '#8b9197' }}>
                    {item.users.join(', ')} · {item.trackCount > 0 ? `${item.trackCount} tracks` : 'Live lobby'}
                  </span>
                </button>
                <button
                  type="button"
                  className="drawer-remove-btn"
                  title={`Leave ${item.name}`}
                  aria-label={`Remove lobby ${item.name}`}
                  onClick={() => onRemoveLobby(item.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  )
}
