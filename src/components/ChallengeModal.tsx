import { useMemo, useState } from 'react'
import { Check, Copy, Link2, Loader2, Sparkles, Upload, Users, X } from 'lucide-react'
import type { ChallengePayload, LastfmPeriod } from '../types'
import { genreMaskToLabels } from '../lib/genres'
import {
  buildChallengeFromCandidates,
  fetchGroupScrobbles,
  parseLastfmUsernames,
  parseManualOrCsvTracks,
  type BuildProgressUpdate,
} from '../lib/lastfm'
import {
  buildLiveLobbyUrl,
  buildMagicUrl,
  formatCutoffDate,
  getLastCompletedWeekCutoffTs,
} from '../lib/magicLink'
import { generateChallengeSeed } from '../lib/prng'
import { loadStoredLastfmApiKey, saveStoredLastfmApiKey } from '../lib/storage'

interface ChallengeModalProps {
  currentChallenge: ChallengePayload
  onClose: () => void
  onActivateChallenge: (payload: ChallengePayload, magicUrl: string) => void
}

export function ChallengeModal({
  currentChallenge,
  onClose,
  onActivateChallenge,
}: ChallengeModalProps) {
  const [tab, setTab] = useState<'lastfm' | 'import'>('lastfm')
  const [name, setName] = useState('')
  const [usernamesText, setUsernamesText] = useState(
    currentChallenge.users[0]?.startsWith('demo_') ? '' : currentChallenge.users.join(', '),
  )
  const [period, setPeriod] = useState<LastfmPeriod>('weeks12')
  const [poolSize, setPoolSize] = useState<number>(100)
  const [apiKey, setApiKey] = useState<string>(() => loadStoredLastfmApiKey())
  const [importText, setImportText] = useState('')

  const [isBuilding, setIsBuilding] = useState(false)
  const [progress, setProgress] = useState<BuildProgressUpdate | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [builtPayload, setBuiltPayload] = useState<ChallengePayload | null>(null)
  const [copiedKind, setCopiedKind] = useState<'frozen' | 'live' | null>(null)

  const cutoffTs = useMemo(() => getLastCompletedWeekCutoffTs(), [])
  const parsedUsers = useMemo(() => parseLastfmUsernames(usernamesText), [usernamesText])

  const frozenUrl = useMemo(() => (builtPayload ? buildMagicUrl(builtPayload) : ''), [builtPayload])
  const liveUrl = useMemo(() => {
    if (!builtPayload || builtPayload.users.length === 0) return ''
    const weeks =
      builtPayload.period === 'weeks4' ? 4 : builtPayload.period === 'weeks26' ? 26 : 12
    return buildLiveLobbyUrl({
      version: 1,
      name: builtPayload.name,
      seed: builtPayload.seed,
      weeks,
      cutoffTs: builtPayload.cutoffTs || cutoffTs,
      maxTracks: builtPayload.tracks.length,
      users: builtPayload.users,
    })
  }, [builtPayload, cutoffTs])

  const genreBreakdown = useMemo(() => {
    if (!builtPayload) return null
    const counts = { Pop: 0, Rock: 0, 'Hip Hop': 0, EDM: 0 }
    for (const t of builtPayload.tracks) {
      for (const lbl of genreMaskToLabels(t.genreMask)) {
        if (lbl in counts) {
          counts[lbl as keyof typeof counts] += 1
        }
      }
    }
    return counts
  }, [builtPayload])

  const handleCopy = async (text: string, kind: 'frozen' | 'live') => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKind(kind)
      window.setTimeout(() => setCopiedKind(null), 2000)
    } catch {
      // Fallback ignored if clipboard unavailable
    }
  }

  const handleBuildFromLastfm = async () => {
    setError(null)
    if (parsedUsers.length === 0) {
      setError('Enter at least one Last.fm username.')
      return
    }
    if (!apiKey.trim()) {
      setError('Enter a free read-only Last.fm API key to fetch scrobble history directly in your browser.')
      return
    }

    saveStoredLastfmApiKey(apiKey)
    setIsBuilding(true)
    setBuiltPayload(null)

    try {
      const { tracks: candidates, cutoffTs: usedCutoff } = await fetchGroupScrobbles({
        users: parsedUsers,
        period,
        cutoffTs,
        apiKey: apiKey.trim(),
        maxCandidates: Math.min(260, poolSize + 50),
        onProgress: setProgress,
      })

      if (candidates.length === 0) {
        throw new Error(
          'No historical scrobbles were found for those accounts in that time window. Try a wider window or check the usernames.',
        )
      }

      const payload = await buildChallengeFromCandidates({
        name: name.trim() || parsedUsers.join(' + '),
        users: parsedUsers,
        period,
        cutoffTs: usedCutoff,
        seed: generateChallengeSeed(),
        candidates,
        maxResolved: poolSize,
        onProgress: setProgress,
      })

      setBuiltPayload(payload)
      onActivateChallenge(payload, buildMagicUrl(payload))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build challenge from Last.fm.')
    } finally {
      setIsBuilding(false)
    }
  }

  const handleBuildFromImport = async () => {
    setError(null)
    const candidates = parseManualOrCsvTracks(importText)
    if (candidates.length === 0) {
      setError('Paste at least one "Artist - Track" line or upload a Last.fm CSV file.')
      return
    }

    setIsBuilding(true)
    setBuiltPayload(null)

    try {
      const groupUsers = parsedUsers.length > 0 ? parsedUsers : ['custom_pool']
      const payload = await buildChallengeFromCandidates({
        name: name.trim() || 'Custom Scrobble Pool',
        users: groupUsers,
        period: 'overall',
        cutoffTs,
        seed: generateChallengeSeed(),
        candidates,
        maxResolved: Math.min(poolSize, candidates.length),
        onProgress: setProgress,
      })
      setBuiltPayload(payload)
      onActivateChallenge(payload, buildMagicUrl(payload))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve imported tracks.')
    } finally {
      setIsBuilding(false)
    }
  }

  const handleCsvFileUpload = async (file: File | undefined) => {
    if (!file) return
    const text = await file.text()
    setImportText(text.slice(0, 500_000))
  }

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
      : 0

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Challenge" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} /> Create Friend Group Challenge
          </h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="pill-tabs">
          <button
            type="button"
            className={`pill-tab${tab === 'lastfm' ? ' active' : ''}`}
            onClick={() => setTab('lastfm')}
          >
            Last.fm Accounts
          </button>
          <button
            type="button"
            className={`pill-tab${tab === 'import' ? ' active' : ''}`}
            onClick={() => setTab('import')}
          >
            Import CSV / Tracklist
          </button>
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="challenge-name-input">
            Challenge name
          </label>
          <input
            id="challenge-name-input"
            type="text"
            className="text-input"
            placeholder="e.g. Friday Night Crew"
            value={name}
            disabled={isBuilding}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {tab === 'lastfm' ? (
          <>
            <div className="field-group">
              <label className="field-label" htmlFor="lastfm-users-input">
                <span>Last.fm usernames (up to 16)</span>
                <span style={{ color: '#8b9197', fontWeight: 500 }}>
                  {parsedUsers.length} account{parsedUsers.length === 1 ? '' : 's'}
                </span>
              </label>
              <textarea
                id="lastfm-users-input"
                className="text-area"
                placeholder={'alice, bob, charlie\nor one username / last.fm profile URL per line'}
                value={usernamesText}
                disabled={isBuilding}
                onChange={(e) => setUsernamesText(e.target.value)}
              />
              {parsedUsers.length > 0 && (
                <div className="tag-row">
                  {parsedUsers.map((u) => (
                    <span key={u} className="tag-chip accent">
                      @{u}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-grid-2">
              <div className="field-group">
                <label className="field-label" htmlFor="lastfm-period-select">
                  Historical window
                </label>
                <select
                  id="lastfm-period-select"
                  className="select-input"
                  value={period}
                  disabled={isBuilding}
                  onChange={(e) => setPeriod(e.target.value as LastfmPeriod)}
                >
                  <option value="weeks12">Last 12 completed weeks (locked)</option>
                  <option value="weeks4">Last 4 completed weeks (locked)</option>
                  <option value="weeks26">Last 26 completed weeks (locked)</option>
                  <option value="12month">Top tracks · 12 months (frozen)</option>
                  <option value="overall">Top tracks · All time (frozen)</option>
                </select>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="pool-size-select">
                  Song pool size
                </label>
                <select
                  id="pool-size-select"
                  className="select-input"
                  value={poolSize}
                  disabled={isBuilding}
                  onChange={(e) => setPoolSize(Number(e.target.value))}
                >
                  <option value={60}>60 tracks (shortest URL)</option>
                  <option value={100}>100 tracks (balanced)</option>
                  <option value={150}>150 tracks (deep cuts)</option>
                  <option value={220}>220 tracks (huge group)</option>
                </select>
              </div>
            </div>

            <div className="field-hint" style={{ marginTop: -6, marginBottom: 14 }}>
              Historical cutoff locked to completed weeks ending <strong>{formatCutoffDate(cutoffTs)}</strong> so
              new scrobbles never desync your lobby.
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="lastfm-apikey-input">
                <span>Last.fm API Key (only creator needs this)</span>
              </label>
              <input
                id="lastfm-apikey-input"
                type="password"
                className="text-input"
                placeholder="Paste your read-only Last.fm API key..."
                value={apiKey}
                disabled={isBuilding}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <div className="field-hint">
                Friends opening the magic link do <strong>not</strong> need a key. Get a free instant key at{' '}
                <a href="https://www.last.fm/api/account/create" target="_blank" rel="noreferrer">
                  last.fm/api/account/create
                </a>
                .
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="field-group">
              <label className="field-label" htmlFor="import-tracks-textarea">
                <span>Paste tracks ("Artist - Title") or Last.fm CSV</span>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    color: '#7ee24a',
                    cursor: 'pointer',
                  }}
                >
                  <Upload size={13} /> Upload CSV
                  <input
                    type="file"
                    accept=".csv,.txt"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleCsvFileUpload(e.target.files?.[0])}
                  />
                </label>
              </label>
              <textarea
                id="import-tracks-textarea"
                className="text-area"
                style={{ minHeight: 130 }}
                placeholder={'Lady Gaga & Bruno Mars - Die With A Smile\nThe Killers - Mr. Brightside\nKendrick Lamar - HUMBLE.\nDaft Punk - One More Time'}
                value={importText}
                disabled={isBuilding}
                onChange={(e) => setImportText(e.target.value)}
              />
              <div className="field-hint">
                Works without a Last.fm API key. Supports plain <code>Artist - Track</code> lines or exported Last.fm
                CSV files.
              </div>
            </div>
          </>
        )}

        {error && (
          <div
            style={{
              background: 'rgba(198, 33, 33, 0.16)',
              border: '1px solid rgba(198, 33, 33, 0.5)',
              color: '#fca5a5',
              padding: '9px 12px',
              borderRadius: 6,
              fontSize: '0.8rem',
              marginBottom: 12,
            }}
          >
            {error}
          </div>
        )}

        {isBuilding && progress && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: '0.78rem', color: '#cfd4d9', marginBottom: 6, display: 'flex', justifyContent: 'space-between' }}>
              <span>{progress.message}</span>
              <span>{progressPct}%</span>
            </div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
        )}

        <button
          type="button"
          className="action-btn primary"
          style={{ width: '100%' }}
          disabled={isBuilding}
          onClick={tab === 'lastfm' ? () => void handleBuildFromLastfm() : () => void handleBuildFromImport()}
        >
          {isBuilding ? (
            <>
              <Loader2 size={15} className="spin" /> Building Challenge...
            </>
          ) : (
            <>
              <Sparkles size={15} /> Build Challenge & Generate Magic Link
            </>
          )}
        </button>

        {builtPayload && (
          <div className="magic-link-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <strong style={{ fontSize: '0.82rem', color: '#ffffff', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Link2 size={14} /> Magic Link Ready ({builtPayload.tracks.length} tracks)
              </strong>
              <span style={{ fontSize: '0.7rem', color: '#8b9197' }}>No server · No key for friends</span>
            </div>

            {genreBreakdown && (
              <div className="tag-row">
                {Object.entries(genreBreakdown).map(([g, c]) => (
                  <span key={g} className="tag-chip">
                    {g}: {c}
                  </span>
                ))}
              </div>
            )}

            <div className="magic-link-url">{frozenUrl}</div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="action-btn primary"
                onClick={() => void handleCopy(frozenUrl, 'frozen')}
              >
                {copiedKind === 'frozen' ? <Check size={14} /> : <Copy size={14} />}
                {copiedKind === 'frozen' ? 'Copied Magic Link!' : 'Copy Magic Link'}
              </button>
              {liveUrl && tab === 'lastfm' && (
                <button
                  type="button"
                  className="action-btn secondary"
                  title="Ultra-short link containing only usernames & historical week cutoff (friends need a Last.fm API key)"
                  onClick={() => void handleCopy(liveUrl, 'live')}
                >
                  {copiedKind === 'live' ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKind === 'live' ? 'Copied Short Link' : 'Short Live Link'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
