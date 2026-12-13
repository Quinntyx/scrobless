import type { GuessStatus } from '../types'

/**
 * Iconic bands/artists whose canonical name contains "&", ",", or "+" and must not be split.
 */
const PROTECTED_ARTIST_NAMES: readonly string[] = [
  'simon & garfunkel',
  'hall & oates',
  'daryl hall & john oates',
  'florence + the machine',
  'earth, wind & fire',
  'tyler, the creator',
  'above & beyond',
  'peter, paul and mary',
  'crosby, stills, nash & young',
  'crosby, stills & nash',
  'emerson, lake & palmer',
  'blood, sweat & tears',
  'mumford & sons',
  'tegan and sara',
  'she & him',
  'belle and sebastian',
  'angus & julia stone',
  'nick cave & the bad seeds',
  'tom petty and the heartbreakers',
  'bob marley & the wailers',
  'bruce springsteen & the e street band',
  'huey lewis & the news',
  'echo & the bunnymen',
  'siouxsie and the banshees',
  'florence and the machine',
  'kool & the gang',
  'sly & the family stone',
  'gladys knight & the pips',
  'martha and the vandellas',
  'smokey robinson & the miracles',
  'kc and the sunshine band',
  'big & rich',
  'brooks & dunn',
  'dan + shay',
  'chase & status',
  'axwell /\\ ingrosso',
  'simian mobile disco',
  'of monsters and men',
  'iron & wine',
  'milk & bone',
  'black country, new road',
  'king gizzard & the lizard wizard',
  'twenty one pilots',
]

export function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/["“”]/g, '')
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeArtistToken(raw: string): string {
  return normalizeText(raw).replace(/^the\s+/, '').trim()
}

/**
 * Strips common edition/remaster/feature suffixes so guessing "Everlong" matches
 * "Everlong (Remastered)" or "Runaway" matches "Runaway (feat. Pusha T)".
 */
export function normalizeTrackTitle(raw: string): string {
  let cleaned = raw
    .replace(/\s*[([]\s*(feat\.?|ft\.?|featuring|with)\s+[^)\]]+[)\]]/gi, '')
    .replace(
      /\s*[([]\s*([^)\]]*(remaster|deluxe|radio edit|single version|album version|explicit|clean|bonus track|anniversary|mono|stereo|original mix|extended mix)[^)\]]*)\s*[)\]]/gi,
      '',
    )
    .replace(/\s*-\s*(remaster(ed)?.*|radio edit|single version|album version|original mix|\d{4}\s+remaster.*)$/gi, '')
  return normalizeText(cleaned)
}

/**
 * Extracts all contributing artists from an artist credit string AND optional
 * `(feat. ...)` / `(with ...)` clause inside the track title.
 */
export function extractArtists(artistField: string, titleField = ''): string[] {
  const results = new Set<string>()

  const addParsedSegment = (segment: string) => {
    let working = segment.trim()
    if (!working) return

    // Check for protected artist names first so we keep them intact
    const lower = working.toLowerCase()
    for (const protectedName of PROTECTED_ARTIST_NAMES) {
      if (lower.includes(protectedName)) {
        results.add(normalizeArtistToken(protectedName))
        const regex = new RegExp(protectedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig')
        working = working.replace(regex, ' , ')
      }
    }

    // Split remaining artist string on standard collaboration delimiters
    const parts = working
      .split(/\s*(?:,|&|\+|;|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b|\band\b)\s*/i)
      .map((part) => normalizeArtistToken(part))
      .filter((part) => part.length > 0)

    for (const p of parts) {
      results.add(p)
    }
  }

  addParsedSegment(artistField)

  // Also inspect "(feat. X & Y)" / "[ft. X]" / "(with X)" inside the track title
  const featRegex = /[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]/gi
  let match: RegExpExecArray | null
  while ((match = featRegex.exec(titleField)) !== null) {
    if (match[1]) {
      addParsedSegment(match[1])
    }
  }

  return Array.from(results)
}

export interface GuessTrackLike {
  id?: number
  title: string
  artist: string
  artists?: string[]
}

/**
 * Evaluates a guessed track against the target track according to Songless rules:
 * - green: exact track match (same track ID, OR normalized title matches and at least 1 artist overlaps)
 * - yellow: different track, but at least 1 contributing artist overlaps
 * - red: no hit
 */
export function evaluateGuess(guess: GuessTrackLike, target: GuessTrackLike): Exclude<GuessStatus, 'skipped'> {
  if (guess.id !== undefined && target.id !== undefined && guess.id === target.id) {
    return 'green'
  }

  const guessArtists = new Set(
    guess.artists && guess.artists.length > 0
      ? guess.artists.map(normalizeArtistToken).filter(Boolean)
      : extractArtists(guess.artist, guess.title),
  )
  const targetArtists = new Set(
    target.artists && target.artists.length > 0
      ? target.artists.map(normalizeArtistToken).filter(Boolean)
      : extractArtists(target.artist, target.title),
  )

  let artistOverlap = false
  for (const artist of guessArtists) {
    if (targetArtists.has(artist)) {
      artistOverlap = true
      break
    }
  }

  const sameTitle = normalizeTrackTitle(guess.title) === normalizeTrackTitle(target.title)

  if (sameTitle && artistOverlap) {
    return 'green'
  }

  if (artistOverlap) {
    return 'yellow'
  }

  return 'red'
}
