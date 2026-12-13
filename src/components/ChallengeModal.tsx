import { useMemo, useState } from 'react'
import { Check, Copy, Loader2, Users, X } from 'lucide-react'
import type { ChallengePayload } from '../types'
import { buildMagicUrl } from '../lib/magicLink'
import {
  buildGroupFromSource,
  getBundledLastfmApiKey,
  parsePeopleInput,
  type GroupSourceKind,
  type SimpleProgress,
} from '../lib/sources'

interface ChallengeModalProps {
  currentChallenge: ChallengePayload
  onClose: () => void
  onActivateChallenge: (payload: ChallengePayload, magicUrl: string) => void
}

const SOURCE_OPTIONS: Array<{
  kind: GroupSourceKind
  label: string
  fieldLabel: string
  placeholder: string
}> = [
  {
    kind: 'statsfm',
    label: 'stats.fm',
    fieldLabel: 'People (stats.fm usernames)',
    placeholder: 'sjoerd, alex, henry',
  },
  {
    kind: 'listenbrainz',
    label: 'ListenBrainz',
    fieldLabel: 'People (ListenBrainz usernames)',
    placeholder: 'rob, alice, bob',
  },
  {
    kind: 'artists',
    label: 'Artists',
    fieldLabel: 'Favorite artists',
    placeholder: 'Kendrick Lamar, Radiohead, Daft Punk, Lady Gaga',
  },
]

export function ChallengeModal({
  currentChallenge,
  onClose,
  onActivateChallenge,
}: ChallengeModalProps) {
  const hasBundledLastfm = Boolean(getBundledLastfmApiKey())
  const sources = useMemo(() => {
    if (!hasBundledLastfm) return SOURCE_OPTIONS
    return [
      {
        kind: 'lastfm' as const,
        label: 'Last.fm',
        fieldLabel: 'People (Last.fm usernames)',
        placeholder: 'alice, bob, charlie',
      },
      ...SOURCE_OPTIONS,
    ]
  }, [hasBundledLastfm])

  const [source, setSource] = useState<GroupSourceKind>(hasBundledLastfm ? 'lastfm' : 'statsfm')
  const [name, setName] = useState('')
  const [peopleText, setPeopleText] = useState(
    currentChallenge.users[0]?.startsWith('demo_') ? '' : currentChallenge.users.join(', '),
  )

  const [isBuilding, setIsBuilding] = useState(false)
  const [progress, setProgress] = useState<SimpleProgress | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [createdUrl, setCreatedUrl] = useState<string | null>(null)
  const [createdCount, setCreatedCount] = useState<number>(0)
  const [copied, setCopied] = useState(false)

  const activeSourceMeta = sources.find((s) => s.kind === source) ?? sources[0]
  const parsedEntries = useMemo(() => parsePeopleInput(peopleText, source), [peopleText, source])

  const handleCreate = async () => {
    setError(null)
    if (parsedEntries.length === 0) {
      setError(source === 'artists' ? 'Add at least one artist.' : 'Add at least one person.')
      return
    }

    setIsBuilding(true)
    setCreatedUrl(null)
    setProgress({ message: 'Putting your group together...', pct: 10 })

    try {
      const payload = await buildGroupFromSource({
        source,
        name,
        entries: parsedEntries,
        onProgress: setProgress,
      })
      const url = buildMagicUrl(payload)
      setCreatedUrl(url)
      setCreatedCount(payload.tracks.length)
      onActivateChallenge(payload, url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong creating the group.')
    } finally {
      setIsBuilding(false)
    }
  }

  const handleCopy = async () => {
    if (!createdUrl) return
    try {
      await navigator.clipboard.writeText(createdUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Ignore clipboard failure
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="New group" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} /> New Group
          </h2>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="pill-tabs">
          {sources.map((opt) => (
            <button
              key={opt.kind}
              type="button"
              className={`pill-tab${source === opt.kind ? ' active' : ''}`}
              disabled={isBuilding}
              onClick={() => {
                setSource(opt.kind)
                setError(null)
                setCreatedUrl(null)
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="challenge-name-input">
            Group name
          </label>
          <input
            id="challenge-name-input"
            type="text"
            className="text-input"
            placeholder="Friday Night Crew"
            value={name}
            disabled={isBuilding}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="lastfm-users-input">
            <span>{activeSourceMeta.fieldLabel}</span>
            {parsedEntries.length > 0 && (
              <span style={{ color: '#8b9197', fontWeight: 500 }}>{parsedEntries.length}</span>
            )}
          </label>
          <textarea
            id="lastfm-users-input"
            className="text-area"
            placeholder={activeSourceMeta.placeholder}
            value={peopleText}
            disabled={isBuilding}
            onChange={(e) => setPeopleText(e.target.value)}
          />
          {parsedEntries.length > 0 && (
            <div className="tag-row">
              {parsedEntries.map((u) => (
                <span key={u} className="tag-chip accent">
                  {source === 'artists' ? u : `@${u}`}
                </span>
              ))}
            </div>
          )}
        </div>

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
            <div style={{ fontSize: '0.78rem', color: '#cfd4d9', marginBottom: 6 }}>
              {progress.message}
            </div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${progress.pct}%` }} />
            </div>
          </div>
        )}

        {!createdUrl ? (
          <button
            type="button"
            className="action-btn primary"
            style={{ width: '100%' }}
            disabled={isBuilding || parsedEntries.length === 0}
            onClick={() => void handleCreate()}
          >
            {isBuilding ? (
              <>
                <Loader2 size={15} className="spin" /> Creating...
              </>
            ) : (
              'Make Group'
            )}
          </button>
        ) : (
          <div className="magic-link-box" style={{ marginTop: 4 }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#ffffff' }}>
              Group ready ({createdCount} songs)
            </div>
            <div style={{ fontSize: '0.76rem', color: '#8b9197' }}>
              Send this link to your friends — once they open it, the group stays saved in their browser.
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button type="button" className="action-btn primary" onClick={() => void handleCopy()}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied!' : 'Copy Invite Link'}
              </button>
              <button type="button" className="action-btn secondary" onClick={onClose}>
                Play Now
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
