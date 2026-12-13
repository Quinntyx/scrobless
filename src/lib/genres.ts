import type { GenreKey } from '../types'

export const GENRE_TABS: ReadonlyArray<{ key: GenreKey; label: string }> = [
  { key: 'top', label: 'Top Hits' },
  { key: 'pop', label: 'Pop' },
  { key: 'rock', label: 'Rock' },
  { key: 'hiphop', label: 'Hip Hop' },
  { key: 'edm', label: 'EDM' },
]

export const GENRE_BITS = {
  pop: 1,
  rock: 2,
  hiphop: 4,
  edm: 8,
} as const

export const STAGE_DURATIONS: readonly number[] = [0.1, 0.5, 2, 7, 15]
export const MAX_ATTEMPTS = STAGE_DURATIONS.length
export const TOTAL_CLIP_SECONDS = 15

export function matchesGenre(genreMask: number, genre: GenreKey): boolean {
  if (genre === 'top') return true
  const bit = GENRE_BITS[genre]
  return (genreMask & bit) !== 0
}

export function genreMaskToLabels(genreMask: number): string[] {
  const labels: string[] = []
  if (genreMask & GENRE_BITS.pop) labels.push('Pop')
  if (genreMask & GENRE_BITS.rock) labels.push('Rock')
  if (genreMask & GENRE_BITS.hiphop) labels.push('Hip Hop')
  if (genreMask & GENRE_BITS.edm) labels.push('EDM')
  return labels
}

const POP_KEYWORDS = [
  'pop',
  'k-pop',
  'j-pop',
  'synthpop',
  'synth-pop',
  'dream pop',
  'indie pop',
  'electropop',
  'art pop',
  'bedroom pop',
  'singer/songwriter',
  'singer-songwriter',
  'disco',
  'teen pop',
  'dance pop',
  'hyperpop',
  'city pop',
  'vocal',
]

const ROCK_KEYWORDS = [
  'rock',
  'alternative',
  'indie',
  'metal',
  'punk',
  'grunge',
  'shoegaze',
  'post-punk',
  'emo',
  'hardcore',
  'psychedelic',
  'britpop',
  'garage',
  'progressive',
  'blues',
  'folk',
  'country',
  'americana',
  'screamo',
  'math rock',
  'classic rock',
]

const HIPHOP_KEYWORDS = [
  'hip-hop',
  'hip hop',
  'rap',
  'r&b',
  'rnb',
  'soul',
  'trap',
  'drill',
  'boom bap',
  'grime',
  'funk',
  'neo-soul',
  'cloud rap',
  'phonk',
  'urban',
]

const EDM_KEYWORDS = [
  'electronic',
  'electronica',
  'edm',
  'dance',
  'house',
  'techno',
  'trance',
  'dubstep',
  'drum and bass',
  'drum & bass',
  'dnb',
  'breakbeat',
  'ambient',
  'idm',
  'garage',
  'uk garage',
  'future bass',
  'synthwave',
  'vaporwave',
  'chiptune',
  'electro',
  'club',
  'hardstyle',
  'jungle',
  'lo-fi',
  'lofi',
  'downtempo',
  'trip-hop',
]

function containsAny(haystack: string, keywords: string[]): boolean {
  return keywords.some((kw) => haystack.includes(kw))
}

/**
 * Classifies a track into one or more of the 4 Songless sub-genre buckets
 * using iTunes primaryGenreName and optional Last.fm tags.
 */
export function classifyGenreMask(primaryGenre: string, tags: string[] = []): number {
  const combined = [primaryGenre, ...tags].map((s) => s.toLowerCase().trim()).filter(Boolean)
  let mask = 0

  for (const token of combined) {
    if (token === 'pop' || containsAny(token, POP_KEYWORDS)) {
      mask |= GENRE_BITS.pop
    }
    if (containsAny(token, ROCK_KEYWORDS) && !token.includes('uk garage')) {
      mask |= GENRE_BITS.rock
    }
    if (containsAny(token, HIPHOP_KEYWORDS)) {
      mask |= GENRE_BITS.hiphop
    }
    if (containsAny(token, EDM_KEYWORDS) && !token.includes('garage rock')) {
      mask |= GENRE_BITS.edm
    }
  }

  // Fallback based on primary genre alone if tags were empty or unusual (e.g. Soundtrack, Jazz)
  if (mask === 0) {
    const p = primaryGenre.toLowerCase()
    if (p.includes('dance') || p.includes('electronic')) mask |= GENRE_BITS.edm
    else if (p.includes('hip') || p.includes('rap') || p.includes('r&b') || p.includes('soul')) mask |= GENRE_BITS.hiphop
    else if (p.includes('rock') || p.includes('alt') || p.includes('metal') || p.includes('punk')) mask |= GENRE_BITS.rock
    else mask |= GENRE_BITS.pop
  }

  return mask
}
