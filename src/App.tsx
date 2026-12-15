import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Loader2, Pause, Play } from 'lucide-react'
import type {
  CategoryTab,
  ChallengePayload,
  DailyProgressMap,
  EndlessProgressEntry,
  GameMode,
  GenreKey,
  GuessEntry,
  JoinedLobby,
  LiveLobbyConfig,
  RoundState,
  SearchCandidate,
  Track,
} from './types'
import { GLOBAL_PREHYDRATED_TRACKS, STARTER_CHALLENGE } from './data/starterChallenge'
import { evaluateGuess } from './lib/artistMatch'
import { MAX_ATTEMPTS, STAGE_DURATIONS, TOTAL_CLIP_SECONDS, getChallengeTabs, matchesGenre } from './lib/genres'
import { hydrateCompactTracks } from './lib/itunes'
import { buildChallengeFromCandidates, fetchGroupScrobbles, type BuildProgressUpdate } from './lib/lastfm'
import { buildGroupFromSource, getBundledLastfmApiKey } from './lib/sources'
import {
  buildLiveLobbyUrl,
  buildMagicUrl,
  decodeChallenge,
  decodeLiveLobby,
  encodeLiveLobby,
  getChallengeFingerprint,
  parseChallengeHash,
} from './lib/magicLink'
import {
  fnv1a32,
  formatCountdownToMidnight,
  getLocalDateKey,
  pickTrackForDateAndRound,
} from './lib/prng'
import {
  exportUserDataToken,
  hasTransferableUserData,
  importUserDataToken,
  loadActiveLobbyId,
  loadDailyProgress,
  loadEndlessProgress,
  loadJoinedLobbies,
  loadStoredLastfmApiKey,
  migrateLegacyGlobalProgress,
  removeJoinedLobby,
  saveActiveLobbyId,
  saveDailyRound,
  saveEndlessProgress,
  saveStoredLastfmApiKey,
  upsertJoinedLobby,
} from './lib/storage'
import { useAudioSnippet } from './hooks/useAudioSnippet'
import { Header } from './components/Header'
import { LobbyBar } from './components/LobbyBar'
import { GenreTabs } from './components/GenreTabs'
import { GuessBoard } from './components/GuessBoard'
import { AudioTimeline } from './components/AudioTimeline'
import { GuessInput } from './components/GuessInput'
import { PreviousDaysBar } from './components/PreviousDaysBar'
import { BottomModeStrip } from './components/BottomModeStrip'
import { ChallengeModal } from './components/ChallengeModal'
import { ResultsModal } from './components/ResultsModal'
import { StatsModal } from './components/StatsModal'
import { HelpModal } from './components/HelpModal'
import { MenuDrawer } from './components/MenuDrawer'

function buildShareText(params: {
  challengeName: string
  mode: GameMode
  genre: GenreKey
  tabs: readonly CategoryTab[]
  dateKey: string
  endlessRound: number
  guesses: GuessEntry[]
  outcome: 'won' | 'lost'
  siteUrl: string
}): string {
  const genreLabel = params.tabs.find((t) => t.key === params.genre)?.label ?? 'Top Hits'
  const header =
    params.mode === 'daily'
      ? `Scrobless · ${params.challengeName} (${genreLabel}) · ${params.dateKey}`
      : `Scrobless · ${params.challengeName} (${genreLabel}) #${params.endlessRound}`

  const filled: string[] = params.guesses.map((g) => {
    if (g.status === 'green') return '🟩'
    if (g.status === 'yellow') return '🟨'
    if (g.status === 'red') return '🟥'
    return '⬛'
  })
  while (filled.length < MAX_ATTEMPTS) {
    filled.push('⬜')
  }

  const icon = params.outcome === 'won' ? '🔊' : '🔇'
  return `${header}\n${icon} ${filled.join('')}\n${params.siteUrl}`
}

function modeFromPathname(pathname: string): GameMode {
  return pathname.replace(/\/+$/, '').endsWith('/unlimited') ? 'endless' : 'daily'
}

function liveLobbyId(config: LiveLobbyConfig): string {
  const src = config.source ?? 'lastfm'
  return `live_${fnv1a32(`${src}|${config.seed}|${config.cutoffTs}|${config.weeks}|${config.users.join(',')}`).toString(36)}`
}

export function App() {
  const todayKey = useMemo(() => getLocalDateKey(), [])

  const [joinedLobbies, setJoinedLobbies] = useState<JoinedLobby[]>(() => loadJoinedLobbies())
  const [activeLobbyId, setActiveLobbyId] = useState<string | null>(() => loadActiveLobbyId())

  const [challenge, setChallenge] = useState<ChallengePayload>(STARTER_CHALLENGE)
  const [isStarterMix, setIsStarterMix] = useState(true)
  const [tracks, setTracks] = useState<Track[]>([])
  const [loadingTracks, setLoadingTracks] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Live lobby link (`#l=...`) state if opened without cached tracks or API key yet
  const [pendingLiveLobby, setPendingLiveLobby] = useState<LiveLobbyConfig | null>(null)
  const [liveApiKeyInput, setLiveApiKeyInput] = useState(() => loadStoredLastfmApiKey())
  const [liveBuildProgress, setLiveBuildProgress] = useState<BuildProgressUpdate | null>(null)

  const [genre, setGenre] = useState<GenreKey>('top')
  const [mode, setModeState] = useState<GameMode>(() => modeFromPathname(window.location.pathname))
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey)

  const setMode = useCallback((next: GameMode | ((prev: GameMode) => GameMode)) => {
    setModeState((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next
      const targetPath = resolved === 'endless' ? '/unlimited' : '/'
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', `${targetPath}${window.location.search}`)
      }
      return resolved
    })
  }, [])

  // Sync mode on browser Back/Forward navigation
  useEffect(() => {
    const onPopState = () => {
      setModeState(modeFromPathname(window.location.pathname))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const fingerprint = useMemo(() => getChallengeFingerprint(challenge), [challenge])

  const [dailyProgress, setDailyProgress] = useState<DailyProgressMap>(() => loadDailyProgress(fingerprint))
  const [endlessProgress, setEndlessProgress] = useState<EndlessProgressEntry>(() =>
    loadEndlessProgress(fingerprint, 'top', todayKey),
  )
  const [selectedEndlessRound, setSelectedEndlessRound] = useState<number>(() =>
    loadEndlessProgress(fingerprint, 'top', todayKey).currentRound,
  )
  const [progressTick, setProgressTick] = useState(0)

  const [selectedCandidate, setSelectedCandidate] = useState<SearchCandidate | null>(null)
  const [countdown, setCountdown] = useState<string>(() => formatCountdownToMidnight())
  const [toast, setToast] = useState<string | null>(null)
  const [copiedShare, setCopiedShare] = useState(false)
  const [copiedLobbyId, setCopiedLobbyId] = useState<string | null>(null)

  // Modals & Drawer
  const [menuOpen, setMenuOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [statsOpen, setStatsOpen] = useState(false)
  const [challengeModalOpen, setChallengeModalOpen] = useState(false)
  const [resultsModalOpen, setResultsModalOpen] = useState(false)
  const guessInputRef = useRef<HTMLInputElement | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev))
    }, 2600)
  }, [])

  // Countdown tick every second
  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdown(formatCountdownToMidnight())
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  const resolveLiveLobby = useCallback(
    async (config: LiveLobbyConfig, keyToUse = '') => {
      setLoadingTracks(true)
      setLoadError(null)
      try {
        const source = config.source ?? 'lastfm'
        let resolvedPayload: ChallengePayload

        if (source === 'lastfm') {
          if (keyToUse) saveStoredLastfmApiKey(keyToUse)
          const period = config.weeks <= 4 ? 'weeks4' : config.weeks >= 26 ? 'weeks26' : 'weeks12'
          const { tracks: candidates } = await fetchGroupScrobbles({
            users: config.users,
            period,
            cutoffTs: config.cutoffTs,
            apiKey: keyToUse,
            maxCandidates: Math.min(240, config.maxTracks + 40),
            onProgress: setLiveBuildProgress,
          })
          resolvedPayload = await buildChallengeFromCandidates({
            name: config.name,
            users: config.users,
            period,
            cutoffTs: config.cutoffTs,
            seed: config.seed,
            candidates,
            maxResolved: config.maxTracks,
            onProgress: setLiveBuildProgress,
          })
        } else {
          resolvedPayload = await buildGroupFromSource({
            source,
            name: config.name,
            entries: config.users,
            seed: config.seed,
            cutoffTs: config.cutoffTs,
            onProgress: (p) =>
              setLiveBuildProgress({
                phase: 'itunes',
                completed: p.pct,
                total: 100,
                message: p.message,
              }),
          })
        }

        const fp = getChallengeFingerprint(resolvedPayload)
        const joinHash = `#l=${encodeLiveLobby(config)}`
        const lobby: JoinedLobby = {
          id: fp,
          kind: 'live',
          name: resolvedPayload.name,
          users: resolvedPayload.users,
          trackCount: resolvedPayload.tracks.length,
          joinHash,
          payload: resolvedPayload,
          liveConfig: config,
          joinedAt: Date.now(),
          lastPlayedAt: Date.now(),
        }

        // Replace placeholder live lobby entry with the cached-tracks lobby while keeping the short #l= joinHash
        removeJoinedLobby(liveLobbyId(config))
        const updatedLobbies = upsertJoinedLobby(lobby)
        saveActiveLobbyId(lobby.id)
        setJoinedLobbies(updatedLobbies)
        setActiveLobbyId(lobby.id)
        setPendingLiveLobby(null)
        setLiveBuildProgress(null)
        setChallenge(resolvedPayload)
        setIsStarterMix(false)
      } catch (err) {
        setLoadingTracks(false)
        setLiveBuildProgress(null)
        setLoadError(err instanceof Error ? err.message : 'Failed to load lobby tracks.')
      }
    },
    [],
  )

  const activateSavedLobby = useCallback(
    (lobby: JoinedLobby) => {
      saveActiveLobbyId(lobby.id)
      setActiveLobbyId(lobby.id)
      setSelectedDateKey(todayKey)

      if (lobby.payload) {
        setPendingLiveLobby(null)
        setChallenge(lobby.payload)
        setIsStarterMix(false)
        return
      }

      if (lobby.liveConfig) {
        const source = lobby.liveConfig.source ?? 'lastfm'
        setPendingLiveLobby(lobby.liveConfig)
        setIsStarterMix(false)
        if (source !== 'lastfm') {
          void resolveLiveLobby(lobby.liveConfig)
        } else {
          const key = lobby.liveConfig.apiKey || loadStoredLastfmApiKey() || getBundledLastfmApiKey()
          if (key) {
            void resolveLiveLobby(lobby.liveConfig, key)
          } else {
            setLoadingTracks(false)
          }
        }
      }
    },
    [todayKey, resolveLiveLobby],
  )

  /**
   * Handles incoming join links (`#c=...` or `#l=...`):
   * saves the lobby into browser localStorage, activates it, and redirects to the clean base URL
   * so players never need to keep track of magic links after joining once.
   */
  const handleIncomingHashOrRestore = useCallback(() => {
    migrateLegacyGlobalProgress()

    const rawHash = window.location.hash || ''
    const baseUrl = `${window.location.pathname}${window.location.search}`

    // Handle cross-domain / cross-device data transfer links (#import=<token>)
    if (rawHash.startsWith('#import=')) {
      const token = rawHash.slice('#import='.length)
      try {
        importUserDataToken(token)
        window.history.replaceState(null, '', baseUrl)
        showToast('Restored your groups & stats!')
      } catch {
        window.history.replaceState(null, '', baseUrl)
        setLoadError('That transfer link looks corrupted or incomplete.')
      }
      // Fall through to restore active lobby & reload progress from localStorage
    }

    const parsed = parseChallengeHash(window.location.hash)

    if (parsed?.kind === 'frozen') {
      try {
        const decoded = decodeChallenge(parsed.token)
        const fp = getChallengeFingerprint(decoded)
        const lobby: JoinedLobby = {
          id: fp,
          kind: 'frozen',
          name: decoded.name,
          users: decoded.users,
          trackCount: decoded.tracks.length,
          joinHash: `#c=${parsed.token}`,
          payload: decoded,
          joinedAt: Date.now(),
          lastPlayedAt: Date.now(),
        }
        const updated = upsertJoinedLobby(lobby)
        saveActiveLobbyId(lobby.id)
        setJoinedLobbies(updated)
        setActiveLobbyId(lobby.id)
        setPendingLiveLobby(null)
        setChallenge(decoded)
        setIsStarterMix(false)
        setGenre('top')
        setSelectedDateKey(todayKey)

        // Strip magic link hash and redirect cleanly to base page
        window.history.replaceState(null, '', baseUrl)
        showToast(`Joined lobby: ${decoded.name}`)
        return
      } catch {
        window.history.replaceState(null, '', baseUrl)
        setLoadError('That lobby join link looks corrupted or incomplete.')
      }
    } else if (parsed?.kind === 'live') {
      try {
        const liveConfig = decodeLiveLobby(parsed.token)
        const id = liveLobbyId(liveConfig)
        const joinHash = `#l=${encodeLiveLobby(liveConfig)}`

        // If this exact config-only lobby is already cached in localStorage, activate immediately!
        const existingSaved = loadJoinedLobbies().find(
          (l) => l.payload && (l.joinHash === joinHash || (l.liveConfig && liveLobbyId(l.liveConfig) === id)),
        )
        if (existingSaved) {
          window.history.replaceState(null, '', baseUrl)
          activateSavedLobby(existingSaved)
          showToast(`Joined lobby: ${liveConfig.name}`)
          return
        }

        const lobby: JoinedLobby = {
          id,
          kind: 'live',
          name: liveConfig.name,
          users: liveConfig.users.slice(0, 16),
          trackCount: 0,
          joinHash,
          liveConfig,
          joinedAt: Date.now(),
          lastPlayedAt: Date.now(),
        }
        const updated = upsertJoinedLobby(lobby)
        saveActiveLobbyId(lobby.id)
        setJoinedLobbies(updated)
        setActiveLobbyId(lobby.id)
        setPendingLiveLobby(liveConfig)
        setIsStarterMix(false)

        // Strip magic link hash and redirect cleanly to base page
        window.history.replaceState(null, '', baseUrl)
        showToast(`Joined lobby: ${liveConfig.name}`)

        const source = liveConfig.source ?? 'lastfm'
        if (source !== 'lastfm') {
          void resolveLiveLobby(liveConfig)
        } else {
          const key = liveConfig.apiKey || loadStoredLastfmApiKey() || getBundledLastfmApiKey()
          if (key) {
            void resolveLiveLobby(liveConfig, key)
          } else {
            setLoadingTracks(false)
          }
        }
        return
      } catch {
        window.history.replaceState(null, '', baseUrl)
        setLoadError('Invalid live lobby join link.')
      }
    }

    // No join link in URL: restore the explicitly active lobby if one was selected;
    // otherwise stay on Global (never override Global with storedLobbies[0]).
    const storedLobbies = loadJoinedLobbies()
    const storedActiveId = loadActiveLobbyId()
    setJoinedLobbies(storedLobbies)

    if (storedActiveId) {
      const target = storedLobbies.find((l) => l.id === storedActiveId)
      if (target) {
        activateSavedLobby(target)
        return
      }
    }

    setActiveLobbyId(null)
    setPendingLiveLobby(null)
    setChallenge(STARTER_CHALLENGE)
    setIsStarterMix(true)
    setDailyProgress(loadDailyProgress(getChallengeFingerprint(STARTER_CHALLENGE)))
    const restoredEndless = loadEndlessProgress(getChallengeFingerprint(STARTER_CHALLENGE), 'top', todayKey)
    setEndlessProgress(restoredEndless)
    setSelectedEndlessRound(restoredEndless.currentRound)
  }, [todayKey, resolveLiveLobby, activateSavedLobby, showToast])

  useEffect(() => {
    handleIncomingHashOrRestore()
    window.addEventListener('hashchange', handleIncomingHashOrRestore)
    return () => window.removeEventListener('hashchange', handleIncomingHashOrRestore)
  }, [handleIncomingHashOrRestore])

  // Hydrate iTunes metadata & audio preview URLs whenever `challenge` changes
  useEffect(() => {
    if (pendingLiveLobby) return
    if (challenge === STARTER_CHALLENGE) {
      setTracks([...GLOBAL_PREHYDRATED_TRACKS])
      setLoadError(null)
      setLoadingTracks(false)
      return
    }
    let cancelled = false
    setLoadingTracks(true)
    setLoadError(null)

    hydrateCompactTracks(challenge.tracks, challenge.users)
      .then((hydrated) => {
        if (cancelled) return
        if (hydrated.length === 0) {
          setLoadError('Could not load audio previews from iTunes. Check your internet connection and retry.')
        }
        setTracks(hydrated)
        setLoadingTracks(false)
      })
      .catch((err) => {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : 'Failed to fetch track previews.')
        setLoadingTracks(false)
      })

    return () => {
      cancelled = true
    }
  }, [challenge, pendingLiveLobby])

  const categoryTabs = useMemo(() => getChallengeTabs(challenge), [challenge])

  const effectiveGenre: GenreKey = useMemo(
    () => (categoryTabs.some((t) => t.key === genre) ? genre : 'top'),
    [categoryTabs, genre],
  )

  // Reload persistent daily + endless progress whenever challenge or genre changes
  useEffect(() => {
    setDailyProgress(loadDailyProgress(fingerprint))
    const loadedEndless = loadEndlessProgress(fingerprint, effectiveGenre, todayKey)
    setEndlessProgress(loadedEndless)
    setSelectedEndlessRound(loadedEndless.currentRound)
  }, [fingerprint, effectiveGenre, todayKey])

  const genreCounts = useMemo(() => {
    const counts: Record<GenreKey, number> = {}
    for (const tab of categoryTabs) {
      counts[tab.key] = 0
    }
    for (const t of tracks) {
      for (const tab of categoryTabs) {
        if (matchesGenre(t.genreMask, tab.key, categoryTabs)) {
          counts[tab.key] = (counts[tab.key] ?? 0) + 1
        }
      }
    }
    return counts
  }, [tracks, categoryTabs])

  const activeDateKey = mode === 'daily' ? selectedDateKey : todayKey
  const activeRoundIndex = mode === 'daily' ? 0 : selectedEndlessRound

  const activeGenreTracks = useMemo(
    () => tracks.filter((t) => matchesGenre(t.genreMask, effectiveGenre, categoryTabs)),
    [tracks, effectiveGenre, categoryTabs],
  )

  const targetTrack = useMemo(
    () =>
      pickTrackForDateAndRound(
        tracks,
        challenge.seed,
        effectiveGenre,
        activeDateKey,
        activeRoundIndex,
        categoryTabs,
      ),
    [tracks, challenge.seed, effectiveGenre, activeDateKey, activeRoundIndex, categoryTabs],
  )

  const currentRoundState: RoundState = useMemo(() => {
    if (mode === 'daily') {
      const saved = dailyProgress[`${effectiveGenre}:${selectedDateKey}`]
      if (saved && (!targetTrack || saved.targetTrackId === targetTrack.id)) {
        return saved
      }
    } else {
      const saved = endlessProgress.rounds[selectedEndlessRound]
      if (saved && (!targetTrack || saved.targetTrackId === targetTrack.id)) {
        return saved
      }
    }
    return {
      guesses: [],
      outcome: 'playing',
      targetTrackId: targetTrack?.id ?? 0,
    }
  }, [mode, dailyProgress, endlessProgress, effectiveGenre, selectedDateKey, selectedEndlessRound, targetTrack])

  const audio = useAudioSnippet(targetTrack?.previewUrl)

  useEffect(() => {
    setSelectedCandidate(null)
    setResultsModalOpen(false)
    audio.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, genre, selectedDateKey, selectedEndlessRound, fingerprint])

  const unlockedSeconds = useMemo(() => {
    if (currentRoundState.outcome === 'won') {
      // Keep the timeline marker at the exact duration unlocked when solved
      const solvedIdx = Math.max(
        0,
        Math.min(currentRoundState.guesses.length - 1, STAGE_DURATIONS.length - 1),
      )
      return STAGE_DURATIONS[solvedIdx]
    }
    if (currentRoundState.outcome === 'lost') {
      return TOTAL_CLIP_SECONDS
    }
    const stageIdx = Math.min(currentRoundState.guesses.length, STAGE_DURATIONS.length - 1)
    return STAGE_DURATIONS[stageIdx]
  }, [currentRoundState])

  // Seamlessly extend the live stopping boundary if audio is playing when a skip/miss unlocks more time
  useEffect(() => {
    if (audio.isPlaying) {
      audio.setLimit(
        currentRoundState.outcome === 'playing' ? unlockedSeconds : TOTAL_CLIP_SECONDS,
      )
    }
  }, [audio, unlockedSeconds, currentRoundState.outcome])

  const persistRound = useCallback(
    (nextRound: RoundState) => {
      if (mode === 'daily') {
        const updated = saveDailyRound(fingerprint, effectiveGenre, selectedDateKey, nextRound)
        setDailyProgress(updated)
        setProgressTick((t) => t + 1)
      } else {
        const prevEntry = loadEndlessProgress(fingerprint, effectiveGenre, todayKey)
        const wasAlreadyFinished =
          prevEntry.rounds[selectedEndlessRound]?.outcome !== 'playing' &&
          prevEntry.rounds[selectedEndlessRound] !== undefined

        let nextStreak = prevEntry.streak
        let nextBest = prevEntry.bestStreak
        if (!wasAlreadyFinished && nextRound.outcome === 'won') {
          nextStreak += 1
          nextBest = Math.max(nextBest, nextStreak)
        } else if (!wasAlreadyFinished && nextRound.outcome === 'lost') {
          nextStreak = 0
        }

        const nextEntry: EndlessProgressEntry = {
          currentRound: Math.max(prevEntry.currentRound, selectedEndlessRound),
          rounds: {
            ...prevEntry.rounds,
            [selectedEndlessRound]: nextRound,
          },
          streak: nextStreak,
          bestStreak: nextBest,
        }
        saveEndlessProgress(fingerprint, effectiveGenre, todayKey, nextEntry)
        setEndlessProgress(nextEntry)
      }
    },
    [mode, fingerprint, effectiveGenre, selectedDateKey, selectedEndlessRound, todayKey],
  )

  const handleSubmitGuess = () => {
    if (!targetTrack || !selectedCandidate || currentRoundState.outcome !== 'playing') return

    const status = evaluateGuess(selectedCandidate, targetTrack)
    const entry: GuessEntry = {
      status,
      label: `${selectedCandidate.title} - ${selectedCandidate.artist}`,
      trackId: selectedCandidate.id,
      title: selectedCandidate.title,
      artist: selectedCandidate.artist,
    }
    const nextGuesses = [...currentRoundState.guesses, entry]
    const outcome =
      status === 'green' ? 'won' : nextGuesses.length >= MAX_ATTEMPTS ? 'lost' : 'playing'

    const nextRound: RoundState = {
      guesses: nextGuesses,
      outcome,
      targetTrackId: targetTrack.id,
      completedAt: outcome !== 'playing' ? Date.now() : undefined,
    }

    setSelectedCandidate(null)
    if (outcome !== 'playing') {
      audio.stop()
    } else {
      const nextStageIdx = Math.min(nextGuesses.length, STAGE_DURATIONS.length - 1)
      audio.setLimit(STAGE_DURATIONS[nextStageIdx])
    }
    persistRound(nextRound)

    if (outcome === 'won') {
      showToast('Nice ear!')
      window.setTimeout(() => setResultsModalOpen(true), 350)
    } else if (outcome === 'lost') {
      setResultsModalOpen(true)
    } else if (status === 'yellow') {
      showToast('Artist overlap! Keep going.')
    }
  }

  const handleSkip = useCallback(() => {
    if (!targetTrack || currentRoundState.outcome !== 'playing') return

    const entry: GuessEntry = {
      status: 'skipped',
      label: 'Skipped',
    }
    const nextGuesses = [...currentRoundState.guesses, entry]
    const outcome = nextGuesses.length >= MAX_ATTEMPTS ? 'lost' : 'playing'

    const nextRound: RoundState = {
      guesses: nextGuesses,
      outcome,
      targetTrackId: targetTrack.id,
      completedAt: outcome !== 'playing' ? Date.now() : undefined,
    }

    setSelectedCandidate(null)
    if (outcome !== 'playing') {
      audio.stop()
    } else {
      const nextStageIdx = Math.min(nextGuesses.length, STAGE_DURATIONS.length - 1)
      audio.setLimit(STAGE_DURATIONS[nextStageIdx])
    }
    persistRound(nextRound)

    if (outcome === 'lost') {
      setResultsModalOpen(true)
    }
  }, [targetTrack, currentRoundState, audio, persistRound])

  const handleAdvanceEndless = useCallback(() => {
    const currentFrontier = endlessProgress.currentRound
    const frontierState = endlessProgress.rounds[currentFrontier]
    const frontierUnresolved = !frontierState || frontierState.outcome === 'playing'

    if (selectedEndlessRound < currentFrontier && frontierUnresolved) {
      setSelectedEndlessRound(currentFrontier)
      setResultsModalOpen(false)
      return
    }

    let targetRound = selectedEndlessRound + 1
    while (
      targetRound <= currentFrontier &&
      endlessProgress.rounds[targetRound] &&
      endlessProgress.rounds[targetRound].outcome !== 'playing'
    ) {
      targetRound += 1
    }

    const updated: EndlessProgressEntry = {
      ...endlessProgress,
      currentRound: Math.max(currentFrontier, targetRound),
    }
    saveEndlessProgress(fingerprint, effectiveGenre, todayKey, updated)
    setEndlessProgress(updated)
    setSelectedEndlessRound(targetRound)
    setResultsModalOpen(false)
  }, [endlessProgress, selectedEndlessRound, fingerprint, effectiveGenre, todayKey])

  const handleAdvanceDaily = useCallback(() => {
    const targetDate = activeDateKey

    // 1. Move to the next unplayed section (category tab) in the current group on targetDate
    const playableTabs = categoryTabs.filter((tab) => (genreCounts[tab.key] ?? 0) > 0)
    const curTabIdx = playableTabs.findIndex((tab) => tab.key === effectiveGenre)
    if (playableTabs.length > 1) {
      const start = curTabIdx >= 0 ? curTabIdx : 0
      for (let step = 1; step < playableTabs.length; step++) {
        const candidate = playableTabs[(start + step) % playableTabs.length]
        const entry = dailyProgress[`${candidate.key}:${targetDate}`]
        if (!entry || entry.outcome === 'playing') {
          setGenre(candidate.key)
          setResultsModalOpen(false)
          return
        }
      }
    }

    // 2. All sections in the current group are done for targetDate -> advance to the next group
    //    (in LobbyBar order: Global first, then joinedLobbies)
    const allGroups: Array<JoinedLobby | null> = [null, ...joinedLobbies]
    const curGroupIdx =
      activeLobbyId === null
        ? 0
        : Math.max(0, joinedLobbies.findIndex((l) => l.id === activeLobbyId) + 1)

    for (let step = 1; step < allGroups.length; step++) {
      const nextGroup = allGroups[(curGroupIdx + step) % allGroups.length]
      if (nextGroup === null) {
        const globalFp = getChallengeFingerprint(STARTER_CHALLENGE)
        const globalProgress = loadDailyProgress(globalFp)
        const globalTabs = getChallengeTabs(STARTER_CHALLENGE)
        const unplayedTab = globalTabs.find((tab) => {
          const hasTracks = STARTER_CHALLENGE.tracks.some((t) =>
            matchesGenre(t.genreMask, tab.key, globalTabs),
          )
          if (!hasTracks) return false
          const entry = globalProgress[`${tab.key}:${targetDate}`]
          return !entry || entry.outcome === 'playing'
        })
        if (unplayedTab) {
          saveActiveLobbyId(null)
          setActiveLobbyId(null)
          setPendingLiveLobby(null)
          setChallenge(STARTER_CHALLENGE)
          setIsStarterMix(true)
          setGenre(unplayedTab.key)
          setSelectedDateKey(targetDate)
          setResultsModalOpen(false)
          return
        }
        continue
      }

      if (nextGroup.payload) {
        const groupFp = getChallengeFingerprint(nextGroup.payload)
        const groupProgress = loadDailyProgress(groupFp)
        const groupTabs = getChallengeTabs(nextGroup.payload)
        const unplayedTab = groupTabs.find((tab) => {
          const hasTracks = nextGroup.payload!.tracks.some((t) =>
            matchesGenre(t.genreMask, tab.key, groupTabs),
          )
          if (!hasTracks) return false
          const entry = groupProgress[`${tab.key}:${targetDate}`]
          return !entry || entry.outcome === 'playing'
        })
        if (unplayedTab) {
          saveActiveLobbyId(nextGroup.id)
          setActiveLobbyId(nextGroup.id)
          setPendingLiveLobby(null)
          setChallenge(nextGroup.payload)
          setIsStarterMix(false)
          setGenre(unplayedTab.key)
          setSelectedDateKey(targetDate)
          setResultsModalOpen(false)
          return
        }
      } else if (nextGroup.liveConfig) {
        activateSavedLobby(nextGroup)
        setGenre('top')
        setSelectedDateKey(targetDate)
        setResultsModalOpen(false)
        return
      }
    }

    // 3. Every section across every group is already complete for targetDate
    setResultsModalOpen(false)
    showToast(
      targetDate === todayKey
        ? 'All daily sections complete for today!'
        : `All daily sections complete for ${targetDate}!`,
    )
  }, [
    activeDateKey,
    todayKey,
    categoryTabs,
    genreCounts,
    effectiveGenre,
    dailyProgress,
    joinedLobbies,
    activeLobbyId,
    activateSavedLobby,
    showToast,
  ])

  const handleNextRound = useCallback(() => {
    if (mode === 'endless') {
      handleAdvanceEndless()
    } else {
      handleAdvanceDaily()
    }
  }, [mode, handleAdvanceEndless, handleAdvanceDaily])

  const handleRefreshLobby = useCallback(
    (lobby: JoinedLobby) => {
      if (!lobby.liveConfig) return
      const config = lobby.liveConfig
      // Remove stale cached track list so the rebuilt pool replaces it cleanly without duplicates
      const pruned = removeJoinedLobby(lobby.id)
      setJoinedLobbies(pruned)
      setPendingLiveLobby(config)
      setIsStarterMix(false)
      setSelectedDateKey(todayKey)
      const source = config.source ?? 'lastfm'
      if (source !== 'lastfm') {
        void resolveLiveLobby(config)
      } else {
        const key = config.apiKey || loadStoredLastfmApiKey() || getBundledLastfmApiKey()
        if (key) {
          void resolveLiveLobby(config, key)
        } else {
          setLoadingTracks(false)
        }
      }
    },
    [todayKey, resolveLiveLobby],
  )

  const currentMagicUrl = useMemo(() => {
    const rootUrl = `${window.location.origin}/`
    if (pendingLiveLobby) return buildLiveLobbyUrl(pendingLiveLobby, rootUrl)
    const activeLobby = activeLobbyId ? joinedLobbies.find((l) => l.id === activeLobbyId) : null
    if (activeLobby?.liveConfig) return buildLiveLobbyUrl(activeLobby.liveConfig, rootUrl)
    if (activeLobby?.joinHash) return `${rootUrl}${activeLobby.joinHash}`
    return buildMagicUrl(challenge, rootUrl)
  }, [challenge, pendingLiveLobby, activeLobbyId, joinedLobbies])

  const handleCopyMagicLink = async () => {
    try {
      await navigator.clipboard.writeText(currentMagicUrl)
      setCopiedShare(true)
      showToast('Lobby join link copied! Send it to your friends.')
      window.setTimeout(() => setCopiedShare(false), 2000)
    } catch {
      showToast('Could not access clipboard.')
    }
  }

  const handleShareResult = async () => {
    if (currentRoundState.outcome === 'playing') return
    const siteUrl = mode === 'endless' ? `${window.location.origin}/unlimited` : window.location.origin
    const text = buildShareText({
      challengeName: challenge.name,
      mode,
      genre: effectiveGenre,
      tabs: categoryTabs,
      dateKey: activeDateKey,
      endlessRound: selectedEndlessRound,
      guesses: currentRoundState.guesses,
      outcome: currentRoundState.outcome,
      siteUrl,
    })
    try {
      await navigator.clipboard.writeText(text)
      setCopiedShare(true)
      showToast('Result copied to clipboard!')
      window.setTimeout(() => setCopiedShare(false), 2000)
    } catch {
      showToast('Could not copy to clipboard.')
    }
  }

  const handleActivateChallenge = (
    payload: ChallengePayload,
    _magicUrl: string,
    liveConfig: LiveLobbyConfig,
  ) => {
    const fp = getChallengeFingerprint(payload)
    const joinHash = `#l=${encodeLiveLobby(liveConfig)}`
    const lobby: JoinedLobby = {
      id: fp,
      kind: 'live',
      name: payload.name,
      users: payload.users,
      trackCount: payload.tracks.length,
      joinHash,
      payload,
      liveConfig,
      joinedAt: Date.now(),
      lastPlayedAt: Date.now(),
    }
    const updated = upsertJoinedLobby(lobby)
    saveActiveLobbyId(lobby.id)
    setJoinedLobbies(updated)
    setActiveLobbyId(lobby.id)
    setPendingLiveLobby(null)
    setChallenge(payload)
    setIsStarterMix(false)
    setGenre('top')
    setSelectedDateKey(todayKey)
    // Keep the browser on the clean base URL
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  }

  const handleRemoveLobby = (lobbyId: string) => {
    const remaining = removeJoinedLobby(lobbyId)
    setJoinedLobbies(remaining)
    if (activeLobbyId === lobbyId) {
      if (remaining.length > 0) {
        activateSavedLobby(remaining[0])
      } else {
        saveActiveLobbyId(null)
        setActiveLobbyId(null)
        setPendingLiveLobby(null)
        setChallenge(STARTER_CHALLENGE)
        setIsStarterMix(true)
      }
    }
    showToast('Removed lobby')
  }

  // Global keyboard shortcuts: Space play/pause, S skip, Tab focus guess bar, Enter next round
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (challengeModalOpen || helpOpen || statsOpen || menuOpen || resultsModalOpen) return

      const target = e.target instanceof HTMLElement ? e.target : null
      const tag = target?.tagName?.toLowerCase()
      const isTextInput =
        tag === 'input' || tag === 'textarea' || tag === 'select' || Boolean(target?.isContentEditable)

      if (e.key === 'Tab' && !e.shiftKey) {
        if (
          currentRoundState.outcome === 'playing' &&
          guessInputRef.current &&
          document.activeElement !== guessInputRef.current &&
          !isTextInput
        ) {
          e.preventDefault()
          guessInputRef.current.focus()
        }
        return
      }

      if ((e.key === 's' || e.key === 'S') && !isTextInput) {
        if (currentRoundState.outcome === 'playing' && targetTrack) {
          e.preventDefault()
          handleSkip()
        }
        return
      }

      if (e.code === 'Space') {
        if (isTextInput) return
        e.preventDefault()
        audio.toggle(unlockedSeconds)
        return
      }

      if (e.key === 'Enter' && !e.repeat && currentRoundState.outcome !== 'playing') {
        if (isTextInput || tag === 'a') return
        if (tag === 'button' && !target?.classList.contains('endless-next-btn')) return
        e.preventDefault()
        handleNextRound()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    audio,
    unlockedSeconds,
    challengeModalOpen,
    helpOpen,
    statsOpen,
    menuOpen,
    resultsModalOpen,
    currentRoundState.outcome,
    targetTrack,
    handleSkip,
    handleNextRound,
  ])

  const nextSkipLabel = useMemo(() => {
    const idx = currentRoundState.guesses.length
    if (idx >= STAGE_DURATIONS.length - 1) return 'Give Up'
    const delta = Number((STAGE_DURATIONS[idx + 1] - STAGE_DURATIONS[idx]).toFixed(1))
    return `Skip (+${delta}s)`
  }, [currentRoundState.guesses.length])

  const isLegacyPagesHost =
    typeof window !== 'undefined' && window.location.hostname === 'scrobless.pages.dev'

  const handleMoveToCustomDomain = () => {
    if (hasTransferableUserData()) {
      const token = exportUserDataToken()
      window.location.href = `https://scrobless.quinntyx.dev/#import=${token}`
    } else {
      window.location.href = 'https://scrobless.quinntyx.dev/'
    }
  }

  const handleCopySyncLink = async () => {
    const token = exportUserDataToken()
    const url = `${window.location.origin}/#import=${token}`
    try {
      await navigator.clipboard.writeText(url)
      showToast('Sync link copied! Open it on another browser or device to transfer your data.')
    } catch {
      showToast('Could not copy sync link to clipboard.')
    }
  }

  return (
    <div className="app-shell">
      {isLegacyPagesHost && (
        <div className="migration-banner">
          <span>Scrobless moved to scrobless.quinntyx.dev</span>
          <button
            type="button"
            className="migration-banner-btn"
            onClick={handleMoveToCustomDomain}
          >
            {hasTransferableUserData() ? 'Move My Data →' : 'Open New Site →'}
          </button>
        </div>
      )}

      <Header
        isStarterMix={isStarterMix}
        onOpenMenu={() => setMenuOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenStats={() => setStatsOpen(true)}
        onToggleArchiveFocus={() => {
          setMode('daily')
          setSelectedDateKey(todayKey)
        }}
        onOpenChallengeModal={() => setChallengeModalOpen(true)}
        onBrandClick={() => {
          setMode('daily')
          setSelectedDateKey(todayKey)
        }}
      />

      <LobbyBar
        lobbies={joinedLobbies}
        activeLobbyId={activeLobbyId}
        activeGenre={effectiveGenre}
        todayKey={todayKey}
        progressTick={progressTick}
        onSelectGlobal={() => {
          saveActiveLobbyId(null)
          setActiveLobbyId(null)
          setPendingLiveLobby(null)
          setChallenge(STARTER_CHALLENGE)
          setIsStarterMix(true)
          setGenre('top')
        }}
        onSelectLobby={activateSavedLobby}
        onOpenNewLobby={() => setChallengeModalOpen(true)}
      />

      <GenreTabs
        tabs={categoryTabs}
        activeGenre={effectiveGenre}
        genreCounts={genreCounts}
        onSelectGenre={(nextGenre) => {
          setGenre(nextGenre)
          setSelectedDateKey(todayKey)
          const nextEndless = loadEndlessProgress(fingerprint, nextGenre, todayKey)
          setEndlessProgress(nextEndless)
          setSelectedEndlessRound(nextEndless.currentRound)
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur()
          }
        }}
      />

      <main className="game-column">
        {pendingLiveLobby ? (
          (pendingLiveLobby.source ?? 'lastfm') === 'lastfm' && !loadingTracks ? (
            <div className="status-card">
              <div className="status-card-title">Join Last.fm Group: {pendingLiveLobby.name}</div>
              <div className="status-card-sub">
                Accounts: <strong>{pendingLiveLobby.users.join(', ')}</strong> · Locked through{' '}
                <strong>{new Date(pendingLiveLobby.cutoffTs * 1000).toISOString().slice(0, 10)}</strong>.
                <br />
                Enter a Last.fm API key once to load this group:
              </div>
              <input
                type="password"
                className="text-input"
                placeholder="Paste Last.fm API key..."
                value={liveApiKeyInput}
                onChange={(e) => setLiveApiKeyInput(e.target.value)}
              />
              {loadError && <div className="audio-error-msg">{loadError}</div>}
              <button
                type="button"
                className="action-btn primary"
                style={{ width: '100%' }}
                disabled={!liveApiKeyInput.trim() || loadingTracks}
                onClick={() => void resolveLiveLobby(pendingLiveLobby, liveApiKeyInput.trim())}
              >
                Load Group Tracks
              </button>
            </div>
          ) : loadError && !loadingTracks ? (
            <div className="status-card">
              <div className="status-card-title">Could not load {pendingLiveLobby.name}</div>
              <div className="status-card-sub">{loadError}</div>
              <button
                type="button"
                className="action-btn primary"
                onClick={() => void resolveLiveLobby(pendingLiveLobby)}
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="status-card">
              <Loader2 size={24} className="spin" />
              <div className="status-card-title">Setting up {pendingLiveLobby.name}...</div>
              <div className="status-card-sub">
                {liveBuildProgress?.message || 'Loading tracks for this group...'}
              </div>
              {liveBuildProgress && liveBuildProgress.total > 0 && (
                <div className="progress-bar-track" style={{ width: '100%', maxWidth: 320 }}>
                  <div
                    className="progress-bar-fill"
                    style={{
                      width: `${Math.min(100, Math.round((liveBuildProgress.completed / liveBuildProgress.total) * 100))}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )
        ) : loadingTracks ? (
          <div className="status-card">
            <Loader2 size={24} className="spin" />
            <div className="status-card-title">Loading {challenge.name}...</div>
            <div className="status-card-sub">
              Fetching playable previews for {challenge.tracks.length} tracks.
            </div>
          </div>
        ) : loadError && tracks.length === 0 ? (
          <div className="status-card">
            <div className="status-card-title">Unable to load tracks</div>
            <div className="status-card-sub">{loadError}</div>
            <button
              type="button"
              className="action-btn primary"
              onClick={() => window.location.reload()}
            >
              Retry
            </button>
          </div>
        ) : !targetTrack ? (
          <div className="status-card">
            <div className="status-card-title">
              No {categoryTabs.find((t) => t.key === effectiveGenre)?.label ?? 'matching'} songs in this group
            </div>
            <div className="status-card-sub">
              Switch to <strong>Top Hits</strong> to play all {tracks.length} songs, or add more Last.fm accounts.
            </div>
            <button type="button" className="action-btn primary" onClick={() => setGenre('top')}>
              Switch to Top Hits
            </button>
          </div>
        ) : (
          <>
            <GuessBoard guesses={currentRoundState.guesses} outcome={currentRoundState.outcome} />

            <AudioTimeline
              unlockedSeconds={unlockedSeconds}
              currentTime={audio.currentTime}
              onBarClick={() =>
                audio.toggle(
                  currentRoundState.outcome === 'playing' ? unlockedSeconds : TOTAL_CLIP_SECONDS,
                )
              }
            />

            {currentRoundState.outcome === 'playing' ? (
              <div className="play-controls-area">
                <button
                  type="button"
                  className={`play-circle-btn${audio.isPlaying ? ' playing' : ''}`}
                  aria-label={audio.isPlaying ? 'Pause snippet' : 'Play snippet'}
                  title="Play / Pause (Space)"
                  onClick={() => audio.toggle(unlockedSeconds)}
                >
                  {audio.isLoading ? (
                    <Loader2 size={20} className="spin" />
                  ) : audio.isPlaying ? (
                    <Pause size={20} />
                  ) : (
                    <Play size={20} style={{ marginLeft: 2 }} />
                  )}
                </button>

                {audio.error && <div className="audio-error-msg">{audio.error}</div>}

                <GuessInput
                  catalog={activeGenreTracks}
                  allowGlobalSearch={isStarterMix}
                  inputRef={guessInputRef}
                  selected={selectedCandidate}
                  disabled={false}
                  nextSkipLabel={nextSkipLabel}
                  onSelect={setSelectedCandidate}
                  onSubmit={handleSubmitGuess}
                  onSkip={handleSkip}
                />
              </div>
            ) : (
              <>
                {currentRoundState.outcome === 'lost' && (
                  <div className="lost-reveal-card" aria-label="Answer reveal">
                    {targetTrack.artworkUrl ? (
                      <img src={targetTrack.artworkUrl} alt={targetTrack.title} className="lost-reveal-art" />
                    ) : (
                      <div className="lost-reveal-art" />
                    )}
                    <div className="lost-reveal-info">
                      <div className="lost-reveal-eyebrow">The song was</div>
                      <div className="lost-reveal-title">{targetTrack.title}</div>
                      <div className="lost-reveal-artist">{targetTrack.artist}</div>
                    </div>
                    <button
                      type="button"
                      className={`play-circle-btn${audio.isPlaying ? ' playing' : ''}`}
                      style={{ width: 38, height: 38, flexShrink: 0 }}
                      aria-label={audio.isPlaying ? 'Pause song' : 'Play song'}
                      onClick={() => audio.toggle(30)}
                    >
                      {audio.isPlaying ? <Pause size={16} /> : <Play size={16} style={{ marginLeft: 2 }} />}
                    </button>
                  </div>
                )}

                <div className="action-buttons-row">
                  <button
                    type="button"
                    className={`action-btn ${currentRoundState.outcome === 'lost' ? 'danger' : 'primary'}`}
                    onClick={() => void handleShareResult()}
                  >
                    {copiedShare ? 'Copied!' : 'Share'}
                  </button>
                  <button
                    type="button"
                    className="action-btn secondary"
                    onClick={() => setResultsModalOpen(true)}
                  >
                    Results
                  </button>
                </div>

                {mode === 'endless' && (
                  <div className="endless-next-wrap">
                    <button
                      type="button"
                      className="endless-next-btn"
                      onClick={handleAdvanceEndless}
                    >
                      Next <ArrowRight size={15} />
                    </button>
                  </div>
                )}
              </>
            )}

            <PreviousDaysBar
              mode={mode}
              genre={effectiveGenre}
              todayKey={todayKey}
              selectedDateKey={selectedDateKey}
              countdown={countdown}
              dailyProgress={dailyProgress}
              endlessProgress={endlessProgress}
              selectedEndlessRound={selectedEndlessRound}
              onSelectDate={(dk) => setSelectedDateKey(dk)}
              onSelectEndlessRound={(r) => {
                setSelectedEndlessRound(r)
                if (r > endlessProgress.currentRound) {
                  const updated = { ...endlessProgress, currentRound: r }
                  saveEndlessProgress(fingerprint, effectiveGenre, todayKey, updated)
                  setEndlessProgress(updated)
                }
              }}
            />

            <BottomModeStrip
              mode={mode}
              challengeName={challenge.name}
              users={challenge.users}
              trackCount={tracks.length}
              isStarterMix={isStarterMix}
              onToggleMode={() => {
                setMode((m) => (m === 'daily' ? 'endless' : 'daily'))
                if (document.activeElement instanceof HTMLElement) {
                  document.activeElement.blur()
                }
              }}
              onOpenChallengeModal={() => setChallengeModalOpen(true)}
              onCopyMagicLink={() => void handleCopyMagicLink()}
            />
          </>
        )}
      </main>

      {challengeModalOpen && (
        <ChallengeModal
          currentChallenge={challenge}
          activeLiveConfig={
            activeLobbyId ? joinedLobbies.find((l) => l.id === activeLobbyId)?.liveConfig : undefined
          }
          onClose={() => setChallengeModalOpen(false)}
          onActivateChallenge={handleActivateChallenge}
        />
      )}

      {resultsModalOpen && targetTrack && currentRoundState.outcome !== 'playing' && (
        <ResultsModal
          track={targetTrack}
          roundState={currentRoundState}
          mode={mode}
          genre={effectiveGenre}
          tabs={categoryTabs}
          dateKey={activeDateKey}
          endlessRound={selectedEndlessRound}
          challengeName={challenge.name}
          isPlayingFull={audio.isPlaying}
          copied={copiedShare}
          onToggleFullPreview={() => audio.toggle(30)}
          onShare={() => void handleShareResult()}
          onNext={handleNextRound}
          onClose={() => setResultsModalOpen(false)}
        />
      )}

      {statsOpen && (
        <StatsModal
          activeFingerprint={fingerprint}
          activeName={challenge.name}
          joinedLobbies={joinedLobbies}
          onClose={() => setStatsOpen(false)}
        />
      )}

      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}

      <MenuDrawer
        open={menuOpen}
        mode={mode}
        activeLobbyId={activeLobbyId}
        joinedLobbies={joinedLobbies}
        copiedLobbyId={copiedLobbyId}
        onClose={() => setMenuOpen(false)}
        onSelectMode={(nextMode) => setMode(nextMode)}
        onOpenChallengeModal={() => setChallengeModalOpen(true)}
        onOpenStats={() => setStatsOpen(true)}
        onCopySyncLink={() => void handleCopySyncLink()}
        onOpenHelp={() => setHelpOpen(true)}
        onCopyLobbyLink={(lobby) => {
          const url = `${window.location.origin}/${lobby.joinHash}`
          void navigator.clipboard.writeText(url).then(() => {
            setCopiedLobbyId(lobby.id)
            showToast('Invite link copied!')
            window.setTimeout(() => setCopiedLobbyId((prev) => (prev === lobby.id ? null : prev)), 2000)
          }).catch(() => {
            showToast('Could not access clipboard.')
          })
        }}
        onRefreshLobby={handleRefreshLobby}
        onSelectLobby={activateSavedLobby}
        onRemoveLobby={handleRemoveLobby}
        onLoadStarterMix={() => {
          saveActiveLobbyId(null)
          setActiveLobbyId(null)
          setPendingLiveLobby(null)
          setChallenge(STARTER_CHALLENGE)
          setIsStarterMix(true)
        }}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  )
}

export default App
