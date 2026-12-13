import { useEffect } from 'react'
import { ArrowRightLeft, BarChart3, Calendar, Check, Copy, Globe, HelpCircle, Infinity as InfinityIcon, Plus, RefreshCw, Trash2, Users, X } from 'lucide-react'
import type { GameMode, JoinedLobby } from '../types'

interface MenuDrawerProps {
  open: boolean
  mode: GameMode
  activeLobbyId: string | null
  joinedLobbies: JoinedLobby[]
  copiedLobbyId: string | null
  onClose: () => void
  onSelectMode: (mode: GameMode) => void
  onOpenChallengeModal: () => void
  onOpenStats: () => void
  onCopySyncLink: () => void
  onOpenHelp: () => void
  onCopyLobbyLink: (lobby: JoinedLobby) => void
  onRefreshLobby: (lobby: JoinedLobby) => void
  onSelectLobby: (lobby: JoinedLobby) => void
  onRemoveLobby: (lobbyId: string) => void
  onLoadStarterMix: () => void
}

export function MenuDrawer({
  open,
  mode,
  activeLobbyId,
  joinedLobbies,
  copiedLobbyId,
  onClose,
  onSelectMode,
  onOpenChallengeModal,
  onOpenStats,
  onCopySyncLink,
  onOpenHelp,
  onCopyLobbyLink,
  onRefreshLobby,
  onSelectLobby,
  onRemoveLobby,
  onLoadStarterMix,
}: MenuDrawerProps) {
  useEffect(() => {
    if (!open) return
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
  }, [open, onClose])

  return (
    <div
      className={`drawer-backdrop${open ? ' open' : ''}`}
      aria-hidden={!open}
      onClick={onClose}
    >
      <aside
        className={`drawer-panel${open ? ' open' : ''}`}
        aria-label="Scrobless menu"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-top">
          <span className="drawer-brand">Scrobless</span>
          <button type="button" className="modal-close-btn" aria-label="Close menu" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="drawer-block">
          <div className="drawer-section-title">Mode</div>
          <div className="drawer-nav-group">
            <button
              type="button"
              className={`drawer-nav-row${mode === 'daily' ? ' active' : ''}`}
              onClick={() => {
                onSelectMode('daily')
                onClose()
              }}
            >
              <Calendar size={15} />
              <span>Daily</span>
            </button>
            <button
              type="button"
              className={`drawer-nav-row${mode === 'endless' ? ' active' : ''}`}
              onClick={() => {
                onSelectMode('endless')
                onClose()
              }}
            >
              <InfinityIcon size={15} />
              <span>Unlimited</span>
            </button>
          </div>
        </div>

        <div className="drawer-block drawer-groups-block">
          <div className="drawer-section-header">
            <span className="drawer-section-title" style={{ marginBottom: 0 }}>Groups</span>
            <button
              type="button"
              className="drawer-inline-add"
              onClick={() => {
                onClose()
                onOpenChallengeModal()
              }}
            >
              <Plus size={13} /> New
            </button>
          </div>

          <div className="drawer-group-list">
            <div className={`drawer-group-card${activeLobbyId === null ? ' active' : ''}`}>
              <button
                type="button"
                className="drawer-group-main"
                onClick={() => {
                  onLoadStarterMix()
                  onClose()
                }}
              >
                <span className="drawer-group-title">
                  <Globe size={13} />
                  <span>Global</span>
                </span>
                <span className="drawer-group-sub">Default playlist</span>
              </button>
            </div>

            {joinedLobbies.map((item) => {
              const isActive = item.id === activeLobbyId
              const isCopied = copiedLobbyId === item.id
              return (
                <div key={item.id} className={`drawer-group-card${isActive ? ' active' : ''}`}>
                  <button
                    type="button"
                    className="drawer-group-main"
                    onClick={() => {
                      onSelectLobby(item)
                      onClose()
                    }}
                  >
                    <span className="drawer-group-title">
                      <Users size={13} />
                      <span>{item.name}</span>
                    </span>
                    <span className="drawer-group-sub">{item.users.join(', ')}</span>
                  </button>

                  <div className="drawer-group-actions">
                    {item.liveConfig && (
                      <button
                        type="button"
                        className="drawer-icon-action"
                        title={`Refresh songs for ${item.name}`}
                        aria-label={`Refresh songs for ${item.name}`}
                        onClick={() => {
                          onClose()
                          onRefreshLobby(item)
                        }}
                      >
                        <RefreshCw size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="drawer-icon-action"
                      title="Copy invite link"
                      aria-label={`Copy invite link for ${item.name}`}
                      onClick={() => onCopyLobbyLink(item)}
                    >
                      {isCopied ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                    <button
                      type="button"
                      className="drawer-icon-action danger"
                      title={`Remove ${item.name}`}
                      aria-label={`Remove ${item.name}`}
                      onClick={() => onRemoveLobby(item.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="drawer-footer">
          <button
            type="button"
            className="drawer-nav-row"
            onClick={() => {
              onClose()
              onOpenStats()
            }}
          >
            <BarChart3 size={15} />
            <span>Stats</span>
          </button>
          <button
            type="button"
            className="drawer-nav-row"
            onClick={() => {
              onCopySyncLink()
              onClose()
            }}
          >
            <ArrowRightLeft size={15} />
            <span>Copy Sync Link</span>
          </button>
          <button
            type="button"
            className="drawer-nav-row"
            onClick={() => {
              onClose()
              onOpenHelp()
            }}
          >
            <HelpCircle size={15} />
            <span>How to Play</span>
          </button>
        </div>
      </aside>
    </div>
  )
}
