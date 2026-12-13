export type GenreKey = string

export interface CategoryTab {
  key: GenreKey
  label: string
  /** 0 for Top Hits (all tracks), or bitmask (1, 2, 4, 8) for dynamic category index 0..3 */
  bit: number
}

export type GameMode = 'daily' | 'endless'

export type GuessStatus = 'skipped' | 'red' | 'yellow' | 'green'

export type LastfmPeriod = 'weeks4' | 'weeks12' | 'weeks26' | 'overall' | '12month' | '6month' | '3month' | '1month'

export interface CompactTrack {
  /** iTunes canonical track ID (up to 48-bit unsigned int) */
  id: number
  /** Bitmask of the challenge's dynamic categories (bit i -> categories[i]) */
  genreMask: number
  /** Bitmask of indices into ChallengePayload.users (up to 16 accounts) */
  listenerMask: number
}

export interface ChallengePayload {
  version: 1 | 2
  name: string
  seed: number
  period: LastfmPeriod
  /** Unix timestamp (seconds) of the historical completed-week cutoff so new scrobbles never desync a lobby */
  cutoffTs: number
  users: string[]
  /** Locked category labels (up to 4) derived from the pool's statistical tag distribution */
  categories?: string[]
  tracks: CompactTrack[]
}

export type LobbySourceKind = 'statsfm' | 'listenbrainz' | 'artists' | 'lastfm'

export interface LiveLobbyConfig {
  version: 1 | 2
  /** Source provider for config-only join links (defaults to 'lastfm' for legacy v1 links) */
  source?: LobbySourceKind
  name: string
  seed: number
  /** Number of completed historical weeks before cutoffTs to aggregate */
  weeks: number
  /** Unix timestamp (seconds) cutoff; only historical data on/before cutoffTs is included */
  cutoffTs: number
  /** Max tracks to resolve into the synchronized pool */
  maxTracks: number
  users: string[]
  /** Optional read-only Last.fm API key if the creator chooses to embed it */
  apiKey?: string
}

export interface Track {
  id: number
  title: string
  artist: string
  artists: string[]
  album: string
  artworkUrl: string
  previewUrl: string
  primaryGenre: string
  releaseYear?: number
  durationMs?: number
  genreMask: number
  listenerMask: number
  listeners: string[]
  trackViewUrl?: string
}

export interface SearchCandidate {
  id: number
  title: string
  artist: string
  artists: string[]
  album?: string
  artworkUrl?: string
}

export interface GuessEntry {
  status: GuessStatus
  label: string
  trackId?: number
  title?: string
  artist?: string
}

export type RoundOutcome = 'playing' | 'won' | 'lost'

export interface RoundState {
  /** Unique key: challengeFingerprint + mode + genre + dateKey + roundIndex */
  guesses: GuessEntry[]
  outcome: RoundOutcome
  targetTrackId: number
  completedAt?: number
}

export interface DailyProgressMap {
  /** Key: `${genre}:${dateKey}` */
  [key: string]: RoundState
}

export interface EndlessProgressEntry {
  /** Current 1-based endless round index for this genre & date (1, 2, 3, ...) */
  currentRound: number
  /** Rounds played today, keyed by roundIndex (1, 2, ...) */
  rounds: Record<number, RoundState>
  /** Consecutive wins in endless mode today */
  streak: number
  bestStreak: number
}

export interface JoinedLobby {
  id: string
  kind: 'frozen' | 'live'
  name: string
  users: string[]
  trackCount: number
  /** Full `#c=...` or `#l=...` join fragment so any member can re-share the lobby join link */
  joinHash: string
  payload?: ChallengePayload
  liveConfig?: LiveLobbyConfig
  joinedAt: number
  lastPlayedAt: number
}
