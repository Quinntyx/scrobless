import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Loader2, Users, X } from 'lucide-react'
import type { ChallengePayload, LiveLobbyConfig } from '../types'
import { buildLiveLobbyUrl, getLastCompletedWeekCutoffTs } from '../lib/magicLink'
import { generateChallengeSeed } from '../lib/prng'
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
  activeLiveConfig?: LiveLobbyConfig
  onClose: () => void
  onActivateChallenge: (payload: ChallengePayload, magicUrl: string, liveConfig: LiveLobbyConfig) => void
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

const GROUP_DRAFT_STORAGE_KEY = 'scrobless:group-draft:v1'

interface StoredGroupDraft {
  source: GroupSourceKind
  name: string
  chips: string[]
  draft: string
}

function loadGroupDraft(): StoredGroupDraft | null {
  try {
    const raw = window.localStorage.getItem(GROUP_DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredGroupDraft>
    if (!parsed || !Array.isArray(parsed.chips)) return null
    const validSource =
      parsed.source === 'statsfm' ||
      parsed.source === 'listenbrainz' ||
      parsed.source === 'artists' ||
      parsed.source === 'lastfm'
        ? parsed.source
        : null
    if (!validSource) return null
    return {
      source: validSource,
      name: typeof parsed.name === 'string' ? parsed.name : '',
      chips: parsed.chips.filter((c): c is string => typeof c === 'string' && c.trim().length > 0),
      draft: typeof parsed.draft === 'string' ? parsed.draft : '',
    }
  } catch {
    return null
  }
}

function saveGroupDraft(draft: StoredGroupDraft): void {
  try {
    window.localStorage.setItem(GROUP_DRAFT_STORAGE_KEY, JSON.stringify(draft))
  } catch {
    // Ignore storage quota errors
  }
}

function clearGroupDraft(): void {
  try {
    window.localStorage.removeItem(GROUP_DRAFT_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

export function ChallengeModal({
  currentChallenge,
  activeLiveConfig,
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

  const initialDraft = useMemo(() => loadGroupDraft(), [])
  const isGlobalActive = currentChallenge.users[0]?.startsWith('demo_') ?? true

  // Match the active lobby's source when pre-filling from it so artist names never land in the stats.fm tab
  const inferredActiveSource: GroupSourceKind | null = useMemo(() => {
    if (isGlobalActive) return null
    if (activeLiveConfig?.source) {
      if (activeLiveConfig.source === 'lastfm' && !hasBundledLastfm) return 'statsfm'
      return activeLiveConfig.source
    }
    if (currentChallenge.period === 'overall' || currentChallenge.users.some((u) => /\s/.test(u))) {
      return 'artists'
    }
    return null
  }, [isGlobalActive, activeLiveConfig, hasBundledLastfm, currentChallenge])

  const [source, setSource] = useState<GroupSourceKind>(() => {
    if (initialDraft) {
      if (initialDraft.source === 'lastfm' && !hasBundledLastfm) return 'statsfm'
      return initialDraft.source
    }
    if (inferredActiveSource) return inferredActiveSource
    return hasBundledLastfm ? 'lastfm' : 'statsfm'
  })
  const [name, setName] = useState(() => initialDraft?.name ?? '')
  const [chips, setChips] = useState<string[]>(() => {
    if (initialDraft && (initialDraft.chips.length > 0 || initialDraft.name || initialDraft.draft)) {
      return initialDraft.chips
    }
    if (isGlobalActive) return []
    const seedUsers = activeLiveConfig?.users?.length ? activeLiveConfig.users : currentChallenge.users
    return inferredActiveSource === 'artists' ? seedUsers.slice(0, 200) : seedUsers.slice(0, 16)
  })
  const [draft, setDraft] = useState(() => initialDraft?.draft ?? '')

  const [isBuilding, setIsBuilding] = useState(false)
  const [progress, setProgress] = useState<SimpleProgress | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [createdUrl, setCreatedUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const inputRef = useRef<HTMLInputElement | null>(null)

  // Auto-save form draft so accidental closes or reloads never lose a long list of entries
  useEffect(() => {
    if (createdUrl) return
    if (chips.length > 0 || name.trim().length > 0 || draft.trim().length > 0) {
      saveGroupDraft({ source, name, chips, draft })
    } else {
      clearGroupDraft()
    }
  }, [source, name, chips, draft, createdUrl])

  // Lock background page scrolling while modal is open so no outer scrollbar shows
  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  const activeSourceMeta = sources.find((s) => s.kind === source) ?? sources[0]

  const maxEntries = source === 'artists' ? 200 : 16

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
        if (next.length >= maxEntries) break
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
      if (!existingLower.has(item.toLowerCase()) && merged.length < maxEntries) {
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
      const seed = generateChallengeSeed()
      const cutoffTs = getLastCompletedWeekCutoffTs()
      const resolvedName =
        name.trim() ||
        (source === 'artists' ? finalEntries.slice(0, 3).join(', ') : finalEntries.join(' + '))
      const liveConfig: LiveLobbyConfig = {
        version: 2,
        source,
        name: resolvedName,
        seed,
        weeks: 12,
        cutoffTs,
        maxTracks: source === 'artists' ? 1000 : 120,
        users: finalEntries,
      }

      const payload = await buildGroupFromSource({
        source,
        name: resolvedName,
        entries: finalEntries,
        seed,
        cutoffTs,
        onProgress: setProgress,
      })
      const url = buildLiveLobbyUrl(liveConfig)
      clearGroupDraft()
      setCreatedUrl(url)
      onActivateChallenge(payload, url, liveConfig)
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
  const looksLikeArtistNames =
    source !== 'artists' && (chips.some((c) => /\s/.test(c)) || /\s/.test(draft.trim()))
  const hasUnsavedWork =
    !createdUrl && (isBuilding || chips.length > 0 || name.trim().length > 0 || draft.trim().length > 0)

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="New group"
      onClick={() => {
        if (!hasUnsavedWork) onClose()
      }}
    >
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
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#8b9197', fontWeight: 500 }}>
                <span>{chips.length}</span>
                {!isBuilding && (
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: '#8b9197',
                      fontSize: '0.72rem',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                    onClick={(e) => {
                      e.preventDefault()
                      setChips([])
                      setDraft('')
                      clearGroupDraft()
                    }}
                  >
                    Clear
                  </button>
                )}
              </span>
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

        {looksLikeArtistNames && !error && !isBuilding && (
          <div
            style={{
              background: 'rgba(202, 138, 4, 0.14)',
              border: '1px solid rgba(202, 138, 4, 0.4)',
              color: '#fde68a',
              padding: '8px 12px',
              borderRadius: 6,
              fontSize: '0.78rem',
              marginBottom: 12,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <span>These look like artist names rather than usernames.</span>
            <button
              type="button"
              style={{
                background: 'rgba(255,255,255,0.1)',
                border: '1px solid rgba(255,255,255,0.2)',
                color: '#ffffff',
                borderRadius: 4,
                padding: '4px 8px',
                fontSize: '0.74rem',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
              onClick={() => {
                setSource('artists')
                setError(null)
              }}
            >
              Use Artists
            </button>
          </div>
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
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <span>{error}</span>
            {source !== 'artists' && (
              <button
                type="button"
                style={{
                  alignSelf: 'flex-start',
                  background: 'rgba(255,255,255,0.1)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: '#ffffff',
                  borderRadius: 4,
                  padding: '4px 9px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                onClick={() => {
                  setSource('artists')
                  setError(null)
                }}
              >
                Switch to Artists tab
              </button>
            )}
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
