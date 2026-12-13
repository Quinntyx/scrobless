import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { SearchCandidate, Track } from '../types'
import { normalizeText } from '../lib/artistMatch'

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
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement | null>(null)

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

  // Strictly filter to songs in the current pool, ranking title/artist prefix matches first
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

  useEffect(() => {
    setHighlightedIndex(0)
  }, [poolMatches.length, query])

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
              if (query.trim().length > 0 && !selected) setDropdownOpen(true)
            }}
            onChange={(e) => {
              const next = e.target.value
              setQuery(next)
              if (selected) onSelect(null)
              setDropdownOpen(next.trim().length > 0)
            }}
            onKeyDown={(e) => {
              if (dropdownOpen && poolMatches.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setHighlightedIndex((i) => (i + 1) % poolMatches.length)
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setHighlightedIndex((i) => (i - 1 + poolMatches.length) % poolMatches.length)
                  return
                }
                if (e.key === 'Enter' && !selected) {
                  e.preventDefault()
                  pickOption(poolMatches[highlightedIndex] ?? poolMatches[0])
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

        {dropdownOpen && !selected && query.trim().length > 0 && (
          <div className="search-dropdown" role="listbox">
            {poolMatches.map((item, idx) => (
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
            {poolMatches.length === 0 && (
              <div className="search-status-row">No songs in this pool match &ldquo;{query.trim()}&rdquo;</div>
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
