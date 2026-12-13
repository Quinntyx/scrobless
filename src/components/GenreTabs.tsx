import type { GenreKey } from '../types'
import { GENRE_TABS } from '../lib/genres'

interface GenreTabsProps {
  activeGenre: GenreKey
  genreCounts: Record<GenreKey, number>
  onSelectGenre: (genre: GenreKey) => void
}

export function GenreTabs({ activeGenre, genreCounts, onSelectGenre }: GenreTabsProps) {
  return (
    <nav className="genre-tabs-wrap" aria-label="Music genres">
      {GENRE_TABS.map((tab) => {
        const isActive = tab.key === activeGenre
        const count = genreCounts[tab.key] ?? 0
        return (
          <button
            key={tab.key}
            type="button"
            className={`genre-tab${isActive ? ' active' : ''}`}
            aria-pressed={isActive}
            onClick={() => onSelectGenre(tab.key)}
            title={`${tab.label} (${count} tracks)`}
          >
            {tab.label}
          </button>
        )
      })}
    </nav>
  )
}
