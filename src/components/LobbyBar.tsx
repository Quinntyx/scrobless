import { Plus } from 'lucide-react'
import type { GenreKey, JoinedLobby } from '../types'
import { loadDailyProgress } from '../lib/storage'

interface LobbyBarProps {
  lobbies: JoinedLobby[]
  activeLobbyId: string | null
  activeGenre: GenreKey
  todayKey: string
  /** Incremented whenever a round updates so status dots re-render cleanly */
  progressTick: number
  onSelectLobby: (lobby: JoinedLobby) => void
  onOpenNewLobby: () => void
}

export function LobbyBar({
  lobbies,
  activeLobbyId,
  activeGenre,
  todayKey,
  progressTick,
  onSelectLobby,
  onOpenNewLobby,
}: LobbyBarProps) {
  if (lobbies.length === 0) return null

  // Suppress unused warning; progressTick triggers re-reading localStorage status dots
  void progressTick

  return (
    <nav className="lobby-bar" aria-label="Joined lobbies">
      {lobbies.map((lobby) => {
        const isActive = lobby.id === activeLobbyId
        const dailyMap = loadDailyProgress(lobby.id)
        const todayState = dailyMap[`${activeGenre}:${todayKey}`]
        const dotClass =
          todayState?.outcome === 'won'
            ? ' won'
            : todayState?.outcome === 'lost'
              ? ' lost'
              : ''

        return (
          <button
            key={lobby.id}
            type="button"
            className={`lobby-chip${isActive ? ' active' : ''}`}
            aria-pressed={isActive}
            title={`${lobby.name} (${lobby.users.join(', ')})`}
            onClick={() => onSelectLobby(lobby)}
          >
            <span className={`lobby-status-dot${dotClass}`} />
            <span className="lobby-chip-name">{lobby.name}</span>
          </button>
        )
      })}

      <button
        type="button"
        className="lobby-chip add"
        title="Create or join a new lobby"
        aria-label="Create new lobby"
        onClick={onOpenNewLobby}
      >
        <Plus size={12} />
      </button>
    </nav>
  )
}
