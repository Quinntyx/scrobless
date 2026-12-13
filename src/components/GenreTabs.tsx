import type { CategoryTab, GenreKey } from '../types'

interface GenreTabsProps {
  tabs: readonly CategoryTab[]
  activeGenre: GenreKey
  genreCounts: Record<GenreKey, number>
  onSelectGenre: (genre: GenreKey) => void
}

export function GenreTabs({ tabs, activeGenre, genreCounts, onSelectGenre }: GenreTabsProps) {
  return (
    <nav className="genre-tabs-wrap" aria-label="Music categories">
      {tabs.map((tab) => {
        const isActive = tab.key === activeGenre
        const count = genreCounts[tab.key] ?? 0
        return (
          <button
            key={tab.key}
            type="button"
            className={`genre-tab${isActive ? ' active' : ''}`}
            aria-pressed={isActive}
            onClick={() => onSelectGenre(tab.key)}
            title={`${tab.label} (${count} songs)`}
          >
            {tab.label}
          </button>
        )
      })}
    </nav>
  )
}
