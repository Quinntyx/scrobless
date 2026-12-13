export type GenreKey = 'top' | 'pop' | 'rock' | 'hiphop' | 'edm'

export type GameMode = 'daily' | 'endless'

export type GuessStatus = 'skipped' | 'red' | 'yellow' | 'green'

export type LastfmPeriod = 'weeks4' | 'weeks12' | 'weeks26' | 'overall' | '12month' | '6month' | '3month' | '1month'

export interface CompactTrack {
  /** iTunes canonical track ID (up to 48-bit unsigned int) */
  id: number
  /** Bitmask of GENRE_BITS (pop=1, rock=2, hiphop=4, edm=8) */
  genreMask: number
  /** Bitmask of indices into ChallengePayload.users (up to 16 accounts) */
  listenerMask: number
}

export interface ChallengePayload {
  version: 1
  name: string
  seed: number
  period: LastfmPeriod
  /** Unix timestamp (seconds) of the historical completed-week cutoff so new scrobbles never desync a lobby */
  cutoffTs: number
  users: string[]
  tracks: CompactTrack[]
}

export interface LiveLobbyConfig {
  version: 1
  name: string
  seed: number
  /** Number of completed historical weeks before cutoffTs to aggregate */
  weeks: number
  /** Unix timestamp (seconds) cutoff; only Last.fm weekly charts with `to <= cutoffTs` are included */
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
