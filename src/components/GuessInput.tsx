import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { SearchCandidate, Track } from '../types'
import { normalizeArtistToken, normalizeText, normalizeTrackTitle } from '../lib/artistMatch'
import { searchItunesCatalog } from '../lib/itunes'

interface GuessInputProps {
  catalog: readonly Track[]
  selected: SearchCandidate | null
  disabled: boolean
  nextSkipLabel: string
  onSelect: (candidate: SearchCandidate | null) => void
  onSubmit: () => void
  onSkip: () => void
}

export function GuessInput({
  catalog,
  selected,
  disabled,
  nextSkipLabel,
  onSelect,
  onSubmit,
  onSkip,
}: GuessInputProps) {
  const [query, setQuery] = useState('')
  const [remoteResults, setRemoteResults] = useState<SearchCandidate[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement | null>(null)

  // Sync displayed text when selection is cleared externally (e.g. after submit/skip)
  useEffect(() => {
    if (!selected) {
      setQuery('')
      setRemoteResults([])
    }
  }, [selected])

  // Close dropdown on outside click
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  // Debounced live iTunes catalog search so players can guess any track (not only pool tracks)
  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2 || selected) {
      setRemoteResults([])
      setIsSearching(false)
      return
    }

    let cancelled = false
    setIsSearching(true)
    const timer = window.setTimeout(async () => {
      const results = await searchItunesCatalog(trimmed, 8)
      if (!cancelled) {
        setRemoteResults(results)
        setIsSearching(false)
      }
    }, 220)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [query, selected])

  // Blend matching tracks from the current challenge pool + live iTunes results, deduplicated
  const combinedResults = useMemo(() => {
    const trimmed = normalizeText(query)
    if (trimmed.length < 2) return []

    const localMatches: SearchCandidate[] = []
    for (const t of catalog) {
      const hay = normalizeText(`${t.title} ${t.artist}`)
      if (hay.includes(trimmed)) {
        localMatches.push({
          id: t.id,
          title: t.title,
          artist: t.artist,
          artists: t.artists,
          album: t.album,
          artworkUrl: t.artworkUrl,
        })
      }
    }

    const seen = new Set<string>()
    const merged: SearchCandidate[] = []
    for (const item of [...localMatches.slice(0, 6), ...remoteResults]) {
      const key = `${normalizeTrackTitle(item.title)}|${normalizeArtistToken(item.artist)}`
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(item)
      if (merged.length >= 10) break
    }
    return merged
  }, [catalog, query, remoteResults])

  useEffect(() => {
    setHighlightedIndex(0)
  }, [combinedResults.length, query])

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
            type="text"
            className="search-input"
            placeholder="Know the song? Search by title or artist..."
            value={query}
            disabled={disabled}
            aria-label="Search for a track"
            onFocus={() => {
              if (query.trim().length >= 2 && !selected) setDropdownOpen(true)
            }}
            onChange={(e) => {
              const next = e.target.value
              setQuery(next)
              if (selected) onSelect(null)
              setDropdownOpen(next.trim().length >= 2)
            }}
            onKeyDown={(e) => {
              if (dropdownOpen && combinedResults.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setHighlightedIndex((i) => (i + 1) % combinedResults.length)
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setHighlightedIndex((i) => (i - 1 + combinedResults.length) % combinedResults.length)
                  return
                }
                if (e.key === 'Enter' && !selected) {
                  e.preventDefault()
                  pickOption(combinedResults[highlightedIndex] ?? combinedResults[0])
                  return
                }
              }
              if (e.key === 'Enter' && selected) {
                e.preventDefault()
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

        {dropdownOpen && !selected && query.trim().length >= 2 && (
          <div className="search-dropdown" role="listbox">
            {combinedResults.map((item, idx) => (
              <button
                key={`${item.id}-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === highlightedIndex}
                className={`search-option${idx === highlightedIndex ? ' highlighted' : ''}`}
                onMouseEnter={() => setHighlightedIndex(idx)}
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
            {isSearching && combinedResults.length === 0 && (
              <div className="search-status-row">Searching tracks...</div>
            )}
            {!isSearching && combinedResults.length === 0 && (
              <div className="search-status-row">No matching tracks found</div>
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
