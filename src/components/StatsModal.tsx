import { useEffect, useMemo, useState } from 'react'
import { BarChart3, X } from 'lucide-react'
import type { JoinedLobby } from '../types'
import { STARTER_CHALLENGE } from '../data/starterChallenge'
import { getChallengeFingerprint } from '../lib/magicLink'
import { computePersonalStats } from '../lib/stats'
import { GuessDistributionCard } from './GuessDistributionCard'

interface StatsModalProps {
  activeFingerprint: string
  activeName: string
  joinedLobbies: JoinedLobby[]
  onClose: () => void
}

export function StatsModal({
  activeFingerprint,
  joinedLobbies,
  onClose,
}: StatsModalProps) {
  const starterFp = useMemo(() => getChallengeFingerprint(STARTER_CHALLENGE), [])

  const scopeOptions = useMemo(() => {
    const list: Array<{ id: string; label: string }> = [{ id: 'all', label: 'All Groups' }]
    for (const l of joinedLobbies) {
      list.push({ id: l.id, label: l.name })
    }
    if (!joinedLobbies.some((l) => l.id === starterFp)) {
      list.push({ id: starterFp, label: 'Starter Mix' })
    }
    return list
  }, [joinedLobbies, starterFp])

  const [selectedScope, setSelectedScope] = useState<string>(() =>
    scopeOptions.some((o) => o.id === activeFingerprint) ? activeFingerprint : 'all',
  )

  useEffect(() => {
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
  }, [onClose])

  const stats = useMemo(
    () => computePersonalStats(selectedScope === 'all' ? undefined : selectedScope),
    [selectedScope],
  )
  const activeScopeLabel =
    scopeOptions.find((o) => o.id === selectedScope)?.label ?? 'All Groups'

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Personal stats" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BarChart3 size={18} /> Your Stats
          </h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="stats-scope-strip" role="tablist" aria-label="Filter stats by group">
          {scopeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={selectedScope === opt.id}
              className={`stats-scope-chip${selectedScope === opt.id ? ' active' : ''}`}
              onClick={() => setSelectedScope(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="results-summary-box" style={{ marginBottom: 14 }}>
          <div className="results-stat-col">
            <div className="results-stat-label">Played</div>
            <div className="results-stat-value">{stats.played}</div>
          </div>
          <div className="results-stat-divider" />
          <div className="results-stat-col">
            <div className="results-stat-label">Win %</div>
            <div className="results-stat-value">{stats.winRate}%</div>
          </div>
          <div className="results-stat-divider" />
          <div className="results-stat-col">
            <div className="results-stat-label">Average</div>
            <div className="results-stat-value">
              {stats.averageGuesses !== null ? stats.averageGuesses.toFixed(1) : '—'}
            </div>
          </div>
        </div>

        <GuessDistributionCard stats={stats} scopeLabel={activeScopeLabel} />
      </div>
    </div>
  )
}
