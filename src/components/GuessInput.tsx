import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Search, X } from 'lucide-react'
import type { SearchCandidate, Track } from '../types'
import { normalizeArtistToken, normalizeText, normalizeTrackTitle } from '../lib/artistMatch'
import { searchItunesCatalog } from '../lib/itunes'

interface GuessInputProps {
  catalog: readonly Track[]
  allowGlobalSearch?: boolean
  inputRef?: RefObject<HTMLInputElement | null>
  selected: SearchCandidate | null
  disabled: boolean
  nextSkipLabel: string
  onSelect: (candidate: SearchCandidate | null) => void
  onSubmit: () => void
  onSkip: () => void
}

export function GuessInput({
  catalog,
  allowGlobalSearch = false,
  inputRef,
  selected,
  disabled,
  nextSkipLabel,
  onSelect,
  onSubmit,
  onSkip,
}: GuessInputProps) {
  const [query, setQuery] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const [remoteState, setRemoteState] = useState<{
    query: string
    results: SearchCandidate[]
    loading: boolean
  }>({ query: '', results: [], loading: false })
  const containerRef = useRef<HTMLDivElement | null>(null)
  const dropdownRef = useRef<HTMLDivElement | null>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const navSourceRef = useRef<'keyboard' | 'mouse'>('keyboard')

  useEffect(() => {
    if (!selected) {
      setQuery('')
    }
  }, [selected])

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  // Filter songs in the current pool, ranking title/artist prefix matches first
  const poolMatches = useMemo(() => {
    const q = normalizeText(query)
    if (!q) return []

    const scored: Array<{ score: number; candidate: SearchCandidate }> = []
    for (const t of catalog) {
      const titleNorm = normalizeText(t.title)
      const artistNorm = normalizeText(t.artist)
      const combined = `${titleNorm} ${artistNorm}`

      if (!combined.includes(q)) continue

      let score = 1
      if (titleNorm.startsWith(q)) score = 4
      else if (artistNorm.startsWith(q)) score = 3
      else if (titleNorm.includes(q)) score = 2

      scored.push({
        score,
        candidate: {
          id: t.id,
          title: t.title,
          artist: t.artist,
          artists: t.artists,
          album: t.album,
          artworkUrl: t.artworkUrl,
        },
      })
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return a.candidate.title.localeCompare(b.candidate.title)
    })

    return scored.slice(0, 12).map((s) => s.candidate)
  }, [catalog, query])

  // In Global mode, also search the full iTunes catalog so players can guess any popular track
  useEffect(() => {
    const trimmed = query.trim()
    if (!allowGlobalSearch || !dropdownOpen || selected || trimmed.length < 2) {
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      setRemoteState({ query: trimmed, results: [], loading: true })
      searchItunesCatalog(trimmed, 10)
        .then((results) => {
          if (!cancelled) {
            setRemoteState({ query: trimmed, results, loading: false })
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRemoteState({ query: trimmed, results: [], loading: false })
          }
        })
    }, 200)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [allowGlobalSearch, dropdownOpen, selected, query])

  const trimmedQuery = query.trim()
  const activeRemote =
    allowGlobalSearch && remoteState.query === trimmedQuery ? remoteState : null
  const isSearchingRemote = Boolean(
    allowGlobalSearch &&
      dropdownOpen &&
      !selected &&
      trimmedQuery.length >= 2 &&
      (activeRemote ? activeRemote.loading : true),
  )

  const options = useMemo(() => {
    if (!allowGlobalSearch || !activeRemote || activeRemote.results.length === 0) {
      return poolMatches
    }

    const seen = new Set<string>()
    const merged: SearchCandidate[] = []

    const addUnique = (item: SearchCandidate) => {
      const key = `${normalizeTrackTitle(item.title)}|${normalizeArtistToken(item.artist)}`
      if (seen.has(key)) return
      seen.add(key)
      merged.push(item)
    }

    for (const item of poolMatches) addUnique(item)
    for (const item of activeRemote.results) addUnique(item)

    return merged.slice(0, 12)
  }, [allowGlobalSearch, activeRemote, poolMatches])

  useEffect(() => {
    navSourceRef.current = 'keyboard'
    setHighlightedIndex(0)
    if (dropdownRef.current) {
      dropdownRef.current.scrollTop = 0
    }
  }, [options.length, query])

  useEffect(() => {
    if (!dropdownOpen || navSourceRef.current !== 'keyboard') return
    const dropdown = dropdownRef.current
    const el = optionRefs.current[highlightedIndex]
    if (!dropdown || !el) return

    const optTop =
      el.offsetParent === dropdown
        ? el.offsetTop
        : el.getBoundingClientRect().top - dropdown.getBoundingClientRect().top + dropdown.scrollTop
    const optBottom = optTop + el.offsetHeight

    if (optTop < dropdown.scrollTop) {
      dropdown.scrollTop = optTop
    } else if (optBottom > dropdown.scrollTop + dropdown.clientHeight) {
      dropdown.scrollTop = optBottom - dropdown.clientHeight
    }
  }, [highlightedIndex, dropdownOpen, options.length])

  const pickOption = (option: SearchCandidate) => {
    onSelect(option)
    setQuery(`${option.title} - ${option.artist}`)
    setDropdownOpen(false)
  }

  return (
    <>
      <div className="search-box-wrap" ref={containerRef}>
        <div className="search-input-shell">
          <Search size={15} className="search-input-icon" />
          <input
            ref={inputRef}
            type="text"
            className="search-input"
            placeholder="Know the song? Search by title or artist..."
            value={query}
            disabled={disabled}
            aria-label="Search for a track"
            onFocus={() => {
              if (query.trim().length > 0 && !selected) setDropdownOpen(true)
            }}
            onChange={(e) => {
              const next = e.target.value
              setQuery(next)
              if (selected) onSelect(null)
              setDropdownOpen(next.trim().length > 0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setDropdownOpen(false)
                e.currentTarget.blur()
                return
              }
              if (dropdownOpen && options.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  navSourceRef.current = 'keyboard'
                  setHighlightedIndex((i) => (i + 1) % options.length)
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  navSourceRef.current = 'keyboard'
                  setHighlightedIndex((i) => (i - 1 + options.length) % options.length)
                  return
                }
                if (e.key === 'Enter' && !selected) {
                  e.preventDefault()
                  e.stopPropagation()
                  pickOption(options[highlightedIndex] ?? options[0])
                  return
                }
              }
              if (e.key === 'Enter' && selected) {
                e.preventDefault()
                e.stopPropagation()
                onSubmit()
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                onSelect(null)
                setDropdownOpen(false)
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {dropdownOpen && !selected && trimmedQuery.length > 0 && (
          <div className="search-dropdown" role="listbox" ref={dropdownRef}>
            {options.map((item, idx) => (
              <button
                key={`${item.id}-${idx}`}
                ref={(node) => {
                  optionRefs.current[idx] = node
                }}
                type="button"
                role="option"
                aria-selected={idx === highlightedIndex}
                className={`search-option${idx === highlightedIndex ? ' highlighted' : ''}`}
                onMouseEnter={() => {
                  navSourceRef.current = 'mouse'
                  setHighlightedIndex(idx)
                }}
                onClick={() => pickOption(item)}
              >
                {item.artworkUrl ? (
                  <img src={item.artworkUrl} alt="" className="search-option-art" loading="lazy" />
                ) : (
                  <div className="search-option-art" />
                )}
                <div className="search-option-text">
                  <div className="search-option-title">{item.title}</div>
                  <div className="search-option-artist">{item.artist}</div>
                </div>
              </button>
            ))}
            {options.length === 0 && isSearchingRemote && (
              <div className="search-status-row">Searching songs&hellip;</div>
            )}
            {options.length === 0 && !isSearchingRemote && (
              <div className="search-status-row">
                {allowGlobalSearch
                  ? `No songs match \u201C${trimmedQuery}\u201D`
                  : `No songs in this pool match \u201C${trimmedQuery}\u201D`}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="action-buttons-row">
        <button type="button" className="action-btn secondary" disabled={disabled} onClick={onSkip}>
          {nextSkipLabel}
        </button>
        <button
          type="button"
          className="action-btn primary"
          disabled={disabled || !selected}
          onClick={onSubmit}
        >
          Submit
        </button>
      </div>
    </>
  )
}
