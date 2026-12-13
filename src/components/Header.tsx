import { Calendar, HelpCircle, Menu, Users } from 'lucide-react'

interface HeaderProps {
  challengeName: string
  users: string[]
  isStarterMix: boolean
  onOpenMenu: () => void
  onOpenHelp: () => void
  onToggleArchiveFocus: () => void
  onOpenChallengeModal: () => void
  onBrandClick: () => void
}

function getInitials(name: string, users: string[]): string {
  if (users.length === 1) {
    return users[0].slice(0, 2).toUpperCase()
  }
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase()
  }
  return (name.slice(0, 2) || 'SC').toUpperCase()
}

export function Header({
  challengeName,
  users,
  isStarterMix,
  onOpenMenu,
  onOpenHelp,
  onToggleArchiveFocus,
  onOpenChallengeModal,
  onBrandClick,
}: HeaderProps) {
  return (
    <header className="top-header">
      <div className="header-left">
        <button
          type="button"
          className="hamburger-btn"
          aria-label="Open menu"
          title="Menu & Saved Challenges"
          onClick={onOpenMenu}
        >
          <Menu size={18} strokeWidth={2.2} />
        </button>
      </div>

      <div className="header-center">
        <h1 className="brand-wordmark" onClick={onBrandClick} title="Scrobless">
          Scrobless
        </h1>
      </div>

      <div className="header-right">
        <button
          type="button"
          className="circle-icon-btn"
          aria-label="How to play"
          title="How to play"
          onClick={onOpenHelp}
        >
          <HelpCircle size={15} strokeWidth={2} />
        </button>

        <button
          type="button"
          className="circle-icon-btn"
          aria-label="Daily archive"
          title="Daily mode & previous days"
          onClick={onToggleArchiveFocus}
        >
          <Calendar size={14} strokeWidth={2} />
        </button>

        <button
          type="button"
          className={`circle-icon-btn${isStarterMix ? ' has-badge' : ''}`}
          aria-label="Create Last.fm group challenge"
          title="Create Last.fm Challenge & Magic Link"
          onClick={onOpenChallengeModal}
        >
          <Users size={14} strokeWidth={2} />
        </button>

        <button
          type="button"
          className="avatar-btn"
          aria-label="Active Last.fm group"
          title={`${challengeName}${users.length > 0 ? ` (${users.join(', ')})` : ''}`}
          onClick={onOpenChallengeModal}
        >
          {getInitials(challengeName, users)}
        </button>
      </div>
    </header>
  )
}
