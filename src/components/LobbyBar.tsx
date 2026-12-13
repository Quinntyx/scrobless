import { Globe, Plus } from 'lucide-react'
import type { GenreKey, JoinedLobby } from '../types'
import { STARTER_CHALLENGE } from '../data/starterChallenge'
import { getChallengeFingerprint } from '../lib/magicLink'
import { loadDailyProgress } from '../lib/storage'

interface LobbyBarProps {
  lobbies: JoinedLobby[]
  activeLobbyId: string | null
  activeGenre: GenreKey
  todayKey: string
  /** Incremented whenever a round updates so status dots re-render cleanly */
  progressTick: number
  onSelectGlobal: () => void
  onSelectLobby: (lobby: JoinedLobby) => void
  onOpenNewLobby: () => void
}

const GLOBAL_FP = getChallengeFingerprint(STARTER_CHALLENGE)

export function LobbyBar({
  lobbies,
  activeLobbyId,
  activeGenre,
  todayKey,
  progressTick,
  onSelectGlobal,
  onSelectLobby,
  onOpenNewLobby,
}: LobbyBarProps) {
  if (lobbies.length === 0) return null

  void progressTick

  const globalDaily = loadDailyProgress(GLOBAL_FP)[`top:${todayKey}`]
  const globalDotClass =
    globalDaily?.outcome === 'won' ? ' won' : globalDaily?.outcome === 'lost' ? ' lost' : ''

  return (
    <nav className="lobby-bar" aria-label="Groups">
      <button
        type="button"
        className={`lobby-chip${activeLobbyId === null ? ' active' : ''}`}
        aria-pressed={activeLobbyId === null}
        title="Global"
        onClick={onSelectGlobal}
      >
        <span className={`lobby-status-dot${globalDotClass}`} />
        <Globe size={11} style={{ flexShrink: 0, opacity: 0.85 }} />
        <span className="lobby-chip-name">Global</span>
      </button>

      {lobbies.map((lobby) => {
        const isActive = lobby.id === activeLobbyId
        const dailyMap = loadDailyProgress(lobby.id)
        const todayState = dailyMap[`${activeGenre}:${todayKey}`] ?? dailyMap[`top:${todayKey}`]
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
        title="New group"
        aria-label="Create new group"
        onClick={onOpenNewLobby}
      >
        <Plus size={12} />
      </button>
    </nav>
  )
}
