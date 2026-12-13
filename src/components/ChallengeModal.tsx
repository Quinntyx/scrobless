import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Loader2, Users, X } from 'lucide-react'
import type { ChallengePayload } from '../types'
import { buildMagicUrl } from '../lib/magicLink'
import {
  buildGroupFromSource,
  getBundledLastfmApiKey,
  normalizeSingleEntry,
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
    fieldLabel: 'People',
    placeholder: 'Type a username and press Enter...',
  },
  {
    kind: 'listenbrainz',
    label: 'ListenBrainz',
    fieldLabel: 'People',
    placeholder: 'Type a username and press Enter...',
  },
  {
    kind: 'artists',
    label: 'Artists',
    fieldLabel: 'Artists',
    placeholder: 'Type an artist and press Enter...',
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
        fieldLabel: 'People',
        placeholder: 'Type a username and press Enter...',
      },
      ...SOURCE_OPTIONS,
    ]
  }, [hasBundledLastfm])

  const [source, setSource] = useState<GroupSourceKind>(hasBundledLastfm ? 'lastfm' : 'statsfm')
  const [name, setName] = useState('')
  const [chips, setChips] = useState<string[]>(() =>
    currentChallenge.users[0]?.startsWith('demo_') ? [] : currentChallenge.users.slice(0, 16),
  )
  const [draft, setDraft] = useState('')

  const [isBuilding, setIsBuilding] = useState(false)
  const [progress, setProgress] = useState<SimpleProgress | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [createdUrl, setCreatedUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const inputRef = useRef<HTMLInputElement | null>(null)

  // Lock background page scrolling while modal is open so no outer scrollbar shows
  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  const activeSourceMeta = sources.find((s) => s.kind === source) ?? sources[0]

  const addEntries = (rawEntries: string[]) => {
    setChips((prev) => {
      const existingLower = new Set(prev.map((c) => c.toLowerCase()))
      const next = prev.slice()
      for (const item of rawEntries) {
        const cleaned = normalizeSingleEntry(item, source)
        if (!cleaned) continue
        const key = cleaned.toLowerCase()
        if (existingLower.has(key)) continue
        existingLower.add(key)
        next.push(cleaned)
        if (next.length >= 16) break
      }
      return next
    })
  }

  const commitDraft = (): string[] => {
    const pending = parsePeopleInput(draft, source)
    if (pending.length === 0) return chips
    const existingLower = new Set(chips.map((c) => c.toLowerCase()))
    const merged = chips.slice()
    for (const item of pending) {
      if (!existingLower.has(item.toLowerCase()) && merged.length < 16) {
        existingLower.add(item.toLowerCase())
        merged.push(item)
      }
    }
    setChips(merged)
    setDraft('')
    return merged
  }

  const removeChip = (idx: number) => {
    setChips((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleCreate = async () => {
    setError(null)
    const finalEntries = commitDraft()
    if (finalEntries.length === 0) {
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
        entries: finalEntries,
        onProgress: setProgress,
      })
      const url = buildMagicUrl(payload)
      setCreatedUrl(url)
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

  const canSubmit = chips.length > 0 || draft.trim().length > 0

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
          <label className="field-label" htmlFor="group-people-composer">
            <span>{activeSourceMeta.fieldLabel}</span>
            {chips.length > 0 && (
              <span style={{ color: '#8b9197', fontWeight: 500 }}>{chips.length}</span>
            )}
          </label>

          <div
            className={`chip-composer${isBuilding ? ' disabled' : ''}`}
            onClick={() => inputRef.current?.focus()}
          >
            {chips.map((item, idx) => (
              <span key={`${item}-${idx}`} className="composer-chip">
                <span>{source === 'artists' ? item : `@${item}`}</span>
                {!isBuilding && (
                  <button
                    type="button"
                    className="composer-chip-remove"
                    aria-label={`Remove ${item}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      removeChip(idx)
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </span>
            ))}

            <input
              ref={inputRef}
              id="group-people-composer"
              type="text"
              className="composer-inline-input"
              placeholder={chips.length === 0 ? activeSourceMeta.placeholder : 'Add another...'}
              value={draft}
              disabled={isBuilding}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (draft.trim()) {
                    addEntries(parsePeopleInput(draft, source))
                    setDraft('')
                  }
                } else if (e.key === 'Backspace' && draft === '' && chips.length > 0) {
                  e.preventDefault()
                  removeChip(chips.length - 1)
                }
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text')
                if (text.includes('\n')) {
                  e.preventDefault()
                  addEntries(parsePeopleInput(text, source))
                }
              }}
            />
          </div>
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
            disabled={isBuilding || !canSubmit}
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
            <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#ffffff' }}>Group ready</div>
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
