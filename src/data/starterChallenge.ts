import type { ChallengePayload, Track } from '../types'
import { extractArtists } from '../lib/artistMatch'
import rawGlobalCatalog from './globalCatalog.json'

interface RawGlobalCatalogEntry {
  id: number
  title: string
  artist: string
  album: string
  artworkUrl: string
  previewUrl: string
  primaryGenre: string
  releaseYear?: number
  genreMask: number
  trackViewUrl?: string
}

const GLOBAL_ROWS = rawGlobalCatalog as readonly RawGlobalCatalogEntry[]

/**
 * Pre-hydrated verified Global catalog (~488 hits sourced from stats.fm global charts
 * and multi-decade Pop, Rock, Hip Hop, and EDM staples). Loads in 0ms with zero
 * startup iTunes lookup requests.
 */
export const GLOBAL_PREHYDRATED_TRACKS: readonly Track[] = GLOBAL_ROWS.map((row) => ({
  id: row.id,
  title: row.title,
  artist: row.artist,
  artists: extractArtists(row.artist, row.title),
  album: row.album,
  artworkUrl: row.artworkUrl,
  previewUrl: row.previewUrl,
  primaryGenre: row.primaryGenre,
  releaseYear: row.releaseYear,
  genreMask: row.genreMask,
  listenerMask: 0,
  listeners: [],
  trackViewUrl: row.trackViewUrl,
}))

/**
 * Frozen Global challenge payload backed by the verified Global catalog.
 * Deterministic across all devices for Daily, previous days, and Endless mode.
 */
export const STARTER_CHALLENGE: ChallengePayload = {
  version: 1,
  name: 'Global',
  seed: 20261212,
  period: 'weeks12',
  cutoffTs: 1796601600,
  users: ['demo_pop', 'demo_rock', 'demo_hiphop', 'demo_edm'],
  tracks: GLOBAL_ROWS.map((row) => ({
    id: row.id,
    genreMask: row.genreMask,
    listenerMask: 0,
  })),
}
