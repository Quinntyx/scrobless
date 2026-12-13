import { BarChart3, Calendar, HelpCircle, Menu, Users } from 'lucide-react'

interface HeaderProps {
  isStarterMix: boolean
  onOpenMenu: () => void
  onOpenHelp: () => void
  onOpenStats: () => void
  onToggleArchiveFocus: () => void
  onOpenChallengeModal: () => void
  onBrandClick: () => void
}

export function Header({
  isStarterMix,
  onOpenMenu,
  onOpenHelp,
  onOpenStats,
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
          title="Menu"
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
          aria-label="Your stats"
          title="Stats"
          onClick={onOpenStats}
        >
          <BarChart3 size={14} strokeWidth={2} />
        </button>

        <button
          type="button"
          className="circle-icon-btn"
          aria-label="Daily archive"
          title="Daily mode"
          onClick={onToggleArchiveFocus}
        >
          <Calendar size={14} strokeWidth={2} />
        </button>

        <button
          type="button"
          className={`circle-icon-btn${isStarterMix ? ' has-badge' : ''}`}
          aria-label="New group"
          title="New group"
          onClick={onOpenChallengeModal}
        >
          <Users size={14} strokeWidth={2} />
        </button>
      </div>
    </header>
  )
}
