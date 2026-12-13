import { describe, expect, it } from 'vitest'
import { findLeadingSilenceOffset } from './audioSilence'
import { evaluateGuess, extractArtists, normalizeTrackTitle } from './artistMatch'
import { canonicalizeTag, classifyGenreMask, GENRE_BITS, selectDynamicCategories } from './genres'
import { parseLastfmUsernames, parseManualOrCsvTracks } from './lastfm'
import {
  decodeChallenge,
  decodeListenerNames,
  decodeLiveLobby,
  encodeChallenge,
  encodeLiveLobby,
  getLastCompletedWeekCutoffTs,
} from './magicLink'
import { feistelPermute, pickTrackForDateAndRound } from './prng'
import { isExcludedArtistTrack, parsePeopleInput, pickBestStatsFmArtistCandidate, verifyHydratedTrackMatch } from './sources'
import { scoreItunesCandidate } from './itunes'
import { computePersonalStats } from './stats'
import {
  exportUserDataToken,
  importUserDataToken,
  loadJoinedLobbies,
  migrateLegacyGlobalProgress,
  saveDailyRound,
  saveEndlessProgress,
  upsertJoinedLobby,
} from './storage'
import { GLOBAL_PREHYDRATED_TRACKS, STARTER_CHALLENGE } from '../data/starterChallenge'
import type { ChallengePayload, Track } from '../types'

describe('artistMatch & Songless evaluation rules', () => {
  it('returns green on exact ID or normalized title + overlapping artist', () => {
    const target = {
      id: 1762656732,
      title: 'Die With A Smile',
      artist: 'Lady Gaga & Bruno Mars',
    }

    expect(evaluateGuess({ id: 1762656732, title: 'Die With A Smile', artist: 'Lady Gaga' }, target)).toBe('green')
    expect(
      evaluateGuess({ id: 999, title: 'Die With A Smile (Radio Edit)', artist: 'Lady Gaga' }, target),
    ).toBe('green')
  })

  it('returns yellow when at least 1 contributing artist overlaps on a different song', () => {
    const target = {
      id: 1762656732,
      title: 'Die With A Smile',
      artist: 'Lady Gaga & Bruno Mars',
    }

    expect(
      evaluateGuess({ id: 576670459, title: 'Just the Way You Are', artist: 'Bruno Mars' }, target),
    ).toBe('yellow')
    expect(
      evaluateGuess({ id: 111, title: 'Bad Romance', artist: 'Lady Gaga' }, target),
    ).toBe('yellow')
  })

  it('extracts featured artists from track titles for yellow overlap checks', () => {
    const target = {
      id: 1443160699,
      title: 'Runaway (feat. Pusha T)',
      artist: 'Kanye West',
    }

    expect(extractArtists(target.artist, target.title)).toContain('pusha t')
    expect(
      evaluateGuess({ id: 222, title: 'Numbers on the Boards', artist: 'Pusha T' }, target),
    ).toBe('yellow')
  })

  it('returns red when neither title nor any artist overlaps', () => {
    const target = {
      id: 1762656732,
      title: 'Die With A Smile',
      artist: 'Lady Gaga & Bruno Mars',
    }

    expect(
      evaluateGuess({ id: 1050204626, title: 'Photograph', artist: 'Ed Sheeran' }, target),
    ).toBe('red')
  })

  it('preserves protected band names containing punctuation', () => {
    expect(extractArtists('Tyler, The Creator')).toContain('tyler the creator')
    expect(extractArtists('Simon & Garfunkel')).toContain('simon garfunkel')
    expect(normalizeTrackTitle('Everlong (2011 Remaster)')).toBe('everlong')
  })
})

describe('magicLink codec (serverless binary + live lobby)', () => {
  it('round-trips a frozen challenge payload including >32-bit iTunes track IDs and cutoffTs', () => {
    const payload: ChallengePayload = {
      version: 1,
      name: 'Friday Night Crew',
      seed: 314159265,
      period: 'weeks12',
      cutoffTs: 1796601600,
      users: ['alice', 'bob', 'charlie'],
      tracks: [
        { id: 1762656732, genreMask: GENRE_BITS.pop, listenerMask: 0b101 },
        { id: 6781024437, genreMask: GENRE_BITS.rock, listenerMask: 0b011 },
        { id: 6800831452, genreMask: GENRE_BITS.edm | GENRE_BITS.pop, listenerMask: 0b111 },
      ],
    }

    const token = encodeChallenge(payload)
    const decoded = decodeChallenge(token)

    expect(decoded).toEqual(payload)
    expect(decodeListenerNames(decoded.tracks[0].listenerMask, decoded.users)).toEqual(['alice', 'charlie'])
    expect(decodeListenerNames(decoded.tracks[1].listenerMask, decoded.users)).toEqual(['alice', 'bob'])
  })

  it('round-trips an ultra-short live lobby join link with historical cutoff', () => {
    const config = {
      version: 1 as const,
      name: 'Office Scrobblers',
      seed: 987654321,
      weeks: 12,
      cutoffTs: 1796601600,
      maxTracks: 100,
      users: ['alice', 'bob'],
    }
    const token = encodeLiveLobby(config)
    expect(token.length).toBeLessThan(200)
    expect(decodeLiveLobby(token)).toEqual(config)
  })

  it('locks historical week cutoff to a completed UTC Sunday strictly before now', () => {
    const saturday = new Date('2026-12-12T23:00:00Z')
    const cutoff = getLastCompletedWeekCutoffTs(saturday)
    const cutoffDate = new Date(cutoff * 1000)
    expect(cutoffDate.getUTCDay()).toBe(0) // Sunday 00:00 UTC
    expect(cutoff).toBeLessThan(Math.floor(saturday.getTime() / 1000))
  })
})

describe('deterministic date-seeded PRNG synchronization', () => {
  const makeTrack = (id: number, genreMask: number): Track => ({
    id,
    title: `Track ${id}`,
    artist: `Artist ${id}`,
    artists: [`artist ${id}`],
    album: '',
    artworkUrl: '',
    previewUrl: `https://example.com/${id}.m4a`,
    primaryGenre: 'Pop',
    genreMask,
    listenerMask: 1,
    listeners: ['alice'],
  })

  const poolA = [
    makeTrack(101, GENRE_BITS.pop),
    makeTrack(202, GENRE_BITS.pop),
    makeTrack(303, GENRE_BITS.pop),
    makeTrack(404, GENRE_BITS.rock),
    makeTrack(505, GENRE_BITS.pop),
  ]
  const poolB = poolA.slice().reverse()

  it('picks the identical Daily and Endless sequence across devices regardless of input ordering', () => {
    for (let round = 0; round < 6; round++) {
      const pickA = pickTrackForDateAndRound(poolA, 424242, 'top', '2026-12-12', round)
      const pickB = pickTrackForDateAndRound(poolB, 424242, 'top', '2026-12-12', round)
      expect(pickA?.id).toBe(pickB?.id)
    }
  })

  it('does not repeat songs during a full pass of Daily (round 0) + Endless (rounds 1..N-1)', () => {
    const seen = new Set<number>()
    for (let round = 0; round < poolA.length; round++) {
      const picked = pickTrackForDateAndRound(poolA, 424242, 'top', '2026-12-12', round)
      expect(picked).not.toBeNull()
      seen.add(picked!.id)
    }
    expect(seen.size).toBe(poolA.length)
  })

  it('filters strictly by genre category', () => {
    const rockPick = pickTrackForDateAndRound(poolA, 424242, 'rock', '2026-12-12', 0)
    expect(rockPick?.id).toBe(404)
  })

  it('evaluates high round indices directly in O(1) as a bijection for every pool size', () => {
    for (const size of [1, 2, 3, 5, 7, 16, 39, 64, 100]) {
      const seen = new Set<number>()
      for (let i = 0; i < size; i++) {
        const out = feistelPermute(i, size, 9912345)
        expect(out).toBeGreaterThanOrEqual(0)
        expect(out).toBeLessThan(size)
        seen.add(out)
      }
      expect(seen.size).toBe(size)
    }

    // Jumping straight to round 499 gives identical deterministic output across devices
    const pickA500 = pickTrackForDateAndRound(poolA, 424242, 'top', '2026-12-12', 499)
    const pickB500 = pickTrackForDateAndRound(poolB, 424242, 'top', '2026-12-12', 499)
    expect(pickA500?.id).toBe(pickB500?.id)
  })
})

describe('Last.fm parsing & genre classification', () => {
  it('parses usernames from commas, newlines, handles, and profile URLs', () => {
    const parsed = parseLastfmUsernames(
      'alice, @bob\nhttps://www.last.fm/user/Charlie/library  ALICE',
    )
    expect(parsed).toEqual(['alice', 'bob', 'Charlie'])
  })

  it('parses manual Artist - Track lists and Last.fm CSV rows', () => {
    const rows = parseManualOrCsvTracks(
      'Lady Gaga - Bad Romance\n"The Killers","Hot Fuss","Mr. Brightside","12 Dec 2026"\n',
    )
    expect(rows).toHaveLength(2)
    expect(rows.map((r) => `${r.artist} - ${r.title}`)).toContain('Lady Gaga - Bad Romance')
    expect(rows.map((r) => `${r.artist} - ${r.title}`)).toContain('The Killers - Mr. Brightside')
  })

  it('maps iTunes genres and Last.fm tags into Songless categories without compound-tag bleed', () => {
    expect(classifyGenreMask('Electronic', ['house', 'dance']) & GENRE_BITS.edm).toBeTruthy()
    expect(classifyGenreMask('Alternative', ['indie rock']) & GENRE_BITS.rock).toBeTruthy()
    expect(classifyGenreMask('Hip-Hop/Rap', ['rap']) & GENRE_BITS.hiphop).toBeTruthy()
    expect(classifyGenreMask('Pop', ['synthpop']) & GENRE_BITS.pop).toBeTruthy()

    // Compound tags must not bleed into unrelated genres (e.g. Arctic Monkeys "garage rock" -> EDM)
    expect(canonicalizeTag('garage rock')).toBe('Indie Rock')
    expect(classifyGenreMask('Alternative', ['garage rock', 'indie rock']) & GENRE_BITS.edm).toBe(0)
    expect(classifyGenreMask('Alternative', ['garage rock', 'indie rock']) & GENRE_BITS.rock).toBeTruthy()

    expect(canonicalizeTag('rap metal')).toBe('Metal')
    expect(classifyGenreMask('Hard Rock', ['rap metal', 'nu metal']) & GENRE_BITS.hiphop).toBe(0)

    expect(canonicalizeTag('pop punk')).toBe('Punk / Emo')
    expect(canonicalizeTag('britpop')).toBe('Indie Rock')
    expect(classifyGenreMask('Alternative', ['pop punk', 'britpop']) & GENRE_BITS.pop).toBe(0)

    expect(canonicalizeTag('alternative hip hop')).toBe('Hip Hop')
    expect(classifyGenreMask('Hip-Hop/Rap', ['alternative hip hop']) & GENRE_BITS.rock).toBe(0)

    expect(canonicalizeTag('acid jazz')).toBe('Jazz')
    expect(canonicalizeTag('uk garage')).toBe('Bass / DnB')
    expect(canonicalizeTag('drum and bass')).toBe('Bass / DnB')
  })

  it('parses newline-delimited stats.fm, ListenBrainz, and artist inputs cleanly without API keys', () => {
    expect(parsePeopleInput('sjoerd\nhttps://stats.fm/alex\n@henry', 'statsfm')).toEqual([
      'sjoerd',
      'alex',
      'henry',
    ])
    expect(parsePeopleInput('https://listenbrainz.org/user/rob\nalice', 'listenbrainz')).toEqual([
      'rob',
      'alice',
    ])
    expect(parsePeopleInput('Tyler, The Creator\nRadiohead\nDaft Punk', 'artists')).toEqual([
      'Tyler, The Creator',
      'Radiohead',
      'Daft Punk',
    ])
  })
})

describe('personal stats aggregation', () => {
  it('computes overall and per-group guess distributions from localStorage', () => {
    window.localStorage.clear()

    // Group A: 1 daily win in 2 tries, 1 endless win in 4 tries, 1 endless loss
    saveDailyRound('ch_alpha', 'top', '2026-12-12', {
      guesses: [
        { status: 'skipped', label: 'Skipped' },
        { status: 'green', label: 'Song A - Artist' },
      ],
      outcome: 'won',
      targetTrackId: 1,
    })
    saveEndlessProgress('ch_alpha', 'top', '2026-12-12', {
      currentRound: 2,
      streak: 0,
      bestStreak: 3,
      rounds: {
        1: {
          guesses: [
            { status: 'skipped', label: 'Skipped' },
            { status: 'skipped', label: 'Skipped' },
            { status: 'red', label: 'Wrong - Artist' },
            { status: 'green', label: 'Song B - Artist' },
          ],
          outcome: 'won',
          targetTrackId: 2,
        },
        2: {
          guesses: Array.from({ length: 5 }, () => ({ status: 'skipped', label: 'Skipped' })),
          outcome: 'lost',
          targetTrackId: 3,
        },
      },
    })

    // Group B: 1 daily win in 1 try
    saveDailyRound('ch_beta', 'pop', '2026-12-12', {
      guesses: [{ status: 'green', label: 'Song C - Artist' }],
      outcome: 'won',
      targetTrackId: 4,
    })

    const alphaStats = computePersonalStats('ch_alpha')
    expect(alphaStats.played).toBe(3)
    expect(alphaStats.won).toBe(2)
    expect(alphaStats.lost).toBe(1)
    expect(alphaStats.winRate).toBe(67)
    expect(alphaStats.averageGuesses).toBe(3)
    expect(alphaStats.bestStreak).toBe(3)
    expect(alphaStats.distribution).toEqual({ 1: 0, 2: 1, 3: 0, 4: 1, 5: 0, X: 1 })

    const allStats = computePersonalStats()
    expect(allStats.played).toBe(4)
    expect(allStats.won).toBe(3)
    expect(allStats.winRate).toBe(75)
    expect(allStats.averageGuesses).toBe(2.3)
    expect(allStats.distribution).toEqual({ 1: 1, 2: 1, 3: 0, 4: 1, 5: 0, X: 1 })
  })
})

describe('dynamic statistical category generation & v2 magic links', () => {
  it('selects genres that reflect the pool distribution instead of rigid tabs', () => {
    const pool = [
      { primaryGenre: 'Metal', tags: ['metal', 'thrash'], releaseYear: 1991 },
      { primaryGenre: 'Metal', tags: ['metal', 'djent'], releaseYear: 2016 },
      { primaryGenre: 'Metal', tags: ['metal'], releaseYear: 2020 },
      { primaryGenre: 'Alternative', tags: ['indie rock', 'shoegaze'], releaseYear: 2014 },
      { primaryGenre: 'Alternative', tags: ['indie rock'], releaseYear: 2018 },
      { primaryGenre: 'Alternative', tags: ['indie rock'], releaseYear: 2022 },
      { primaryGenre: 'Country', tags: ['country'], releaseYear: 2008 },
      { primaryGenre: 'Country', tags: ['country'], releaseYear: 2012 },
      { primaryGenre: 'Jazz', tags: ['jazz'], releaseYear: 1965 },
      { primaryGenre: 'Jazz', tags: ['jazz'], releaseYear: 1972 },
    ]

    const { categories, masks } = selectDynamicCategories(pool)
    expect(categories).toContain('Metal')
    expect(categories).toContain('Country')
    expect(categories).toContain('Jazz')
    expect(categories).not.toContain('EDM')
    expect(categories).not.toContain('Hip Hop')
    expect(masks.some((m) => m !== 0)).toBe(true)

    // Deterministic regardless of input ordering (category labels stay identical)
    const reversed = selectDynamicCategories(pool.slice().reverse())
    expect(reversed.categories).toEqual(categories)
  })

  it('uses chronological decades to partition homogeneous single-artist pools', () => {
    const singleArtistPool = [
      { primaryGenre: 'Pop', tags: [], releaseYear: 2008 },
      { primaryGenre: 'Pop', tags: [], releaseYear: 2009 },
      { primaryGenre: 'Pop', tags: [], releaseYear: 2014 },
      { primaryGenre: 'Pop', tags: [], releaseYear: 2017 },
      { primaryGenre: 'Pop', tags: [], releaseYear: 2022 },
      { primaryGenre: 'Pop', tags: [], releaseYear: 2024 },
    ]
    const { categories } = selectDynamicCategories(singleArtistPool)
    expect(categories).toEqual(['2000s', '2010s', '2020s'])
  })

  it('round-trips v2 magic links carrying locked dynamic categories', () => {
    const v2Payload: ChallengePayload = {
      version: 2,
      name: 'Taylor Swift',
      seed: 12345,
      period: 'overall',
      cutoffTs: 1796601600,
      users: ['Taylor Swift'],
      categories: ['Country', '2010s', '2020s'],
      tracks: [
        { id: 1649434293, genreMask: 0b100, listenerMask: 1 },
        { id: 1468058171, genreMask: 0b010, listenerMask: 1 },
      ],
    }
    const token = encodeChallenge(v2Payload)
    expect(decodeChallenge(token)).toEqual(v2Payload)
  })

  it('prevents back-to-back repeats across cycle boundaries and provides a clean, balanced Global pool', () => {
    expect(STARTER_CHALLENGE.tracks.length).toBeGreaterThanOrEqual(400)
    expect(GLOBAL_PREHYDRATED_TRACKS.length).toBe(STARTER_CHALLENGE.tracks.length)
    const popTracks = GLOBAL_PREHYDRATED_TRACKS.filter((t) => (t.genreMask & GENRE_BITS.pop) !== 0)
    const rockTracks = GLOBAL_PREHYDRATED_TRACKS.filter((t) => (t.genreMask & GENRE_BITS.rock) !== 0)
    const hiphopTracks = GLOBAL_PREHYDRATED_TRACKS.filter((t) => (t.genreMask & GENRE_BITS.hiphop) !== 0)
    const edmTracks = GLOBAL_PREHYDRATED_TRACKS.filter((t) => (t.genreMask & GENRE_BITS.edm) !== 0)

    expect(popTracks.length).toBeGreaterThanOrEqual(90)
    expect(rockTracks.length).toBeGreaterThanOrEqual(90)
    expect(hiphopTracks.length).toBeGreaterThanOrEqual(85)
    expect(edmTracks.length).toBeGreaterThanOrEqual(90)

    // No Rap/R&B dominance in Global Top Hits
    expect(hiphopTracks.length / GLOBAL_PREHYDRATED_TRACKS.length).toBeLessThanOrEqual(0.27)

    // Genre purity checks: rock/k-pop artists never leak into EDM, pop artists never leak into Rock, no Holiday spam
    expect(edmTracks.some((t) => /arctic monkeys|the strokes|stray kids|deftones/i.test(t.artist))).toBe(false)
    expect(rockTracks.some((t) => /billie eilish|taylor swift|lana del rey|mf doom/i.test(t.artist))).toBe(false)
    expect(hiphopTracks.some((t) => /deftones/i.test(t.artist))).toBe(false)
    expect(GLOBAL_PREHYDRATED_TRACKS.some((t) => /holiday|christmas/i.test(t.primaryGenre))).toBe(false)

    // Verify minimum cooldown gap >= floor(N / 2) + 1 across cycle boundaries AND exact bijection per cycle
    for (const poolSize of [2, 3, 5, 10, 24, 25, 40]) {
      const pool = GLOBAL_PREHYDRATED_TRACKS.slice(0, poolSize)
      const minRequiredGap = Math.floor(poolSize / 2) + 1
      for (const seed of [1, 42, 20261212]) {
        const lastSeenAt = new Map<number, number>()
        for (let cycle = 0; cycle < 6; cycle++) {
          const seenInCycle = new Set<number>()
          for (let offset = 0; offset < poolSize; offset++) {
            const round = cycle * poolSize + offset
            const picked = pickTrackForDateAndRound(pool, seed, 'top', '2026-12-12', round)
            expect(picked).not.toBeNull()
            expect(seenInCycle.has(picked!.id)).toBe(false)
            seenInCycle.add(picked!.id)

            const prevRound = lastSeenAt.get(picked!.id)
            if (prevRound !== undefined) {
              expect(round - prevRound).toBeGreaterThanOrEqual(minRequiredGap)
            }
            lastSeenAt.set(picked!.id, round)
          }
          expect(seenInCycle.size).toBe(poolSize)
        }
      }
    }
  })

  it('migrates legacy Global fingerprints to ch_global and round-trips cross-domain #import transfer tokens', () => {
    window.localStorage.clear()
    // Seed legacy 39-track Global progress under ch_1v9cf5y
    saveDailyRound('ch_1v9cf5y', 'top', '2026-12-11', {
      guesses: [{ status: 'green', label: 'Dreams - Fleetwood Mac' }],
      outcome: 'won',
      targetTrackId: 202272624,
    })
    saveEndlessProgress('ch_1v9cf5y', 'top', '2026-12-12', {
      currentRound: 41,
      streak: 5,
      bestStreak: 9,
      rounds: {
        1: {
          guesses: [{ status: 'green', label: 'Song A - Artist' }],
          outcome: 'won',
          targetTrackId: 1,
        },
      },
    })
    upsertJoinedLobby({
      id: 'ch_custom1',
      kind: 'frozen',
      name: 'Taylor Swift',
      users: ['Taylor Swift'],
      trackCount: 12,
      joinHash: '#c=abc',
      joinedAt: 1000,
      lastPlayedAt: 2000,
    })

    // Exporting migrates legacy Global progress and packs everything compactly
    const token = exportUserDataToken()
    expect(token.length).toBeGreaterThan(20)

    // Simulate opening scrobless.quinntyx.dev with clean storage (plus a newly joined lobby)
    window.localStorage.clear()
    upsertJoinedLobby({
      id: 'ch_actualedm',
      kind: 'frozen',
      name: 'Actual EDM',
      users: ['DROELOE'],
      trackCount: 337,
      joinHash: '#c=xyz',
      joinedAt: 3000,
      lastPlayedAt: 3000,
    })

    const res = importUserDataToken(token)
    expect(res.lobbiesAdded).toBe(1)
    expect(res.gamesRestored).toBe(2)

    // Both the existing lobby on the new domain AND the transferred lobby coexist
    const names = loadJoinedLobbies().map((l) => l.name)
    expect(names).toContain('Actual EDM')
    expect(names).toContain('Taylor Swift')

    // Legacy Global progress now lives under stable ch_global and shows up in Global stats
    migrateLegacyGlobalProgress()
    const globalStats = computePersonalStats('ch_global')
    expect(globalStats.played).toBe(2)
    expect(globalStats.won).toBe(2)
    expect(globalStats.bestStreak).toBe(9)
  })

  it('rejects mismatched remix crosswalks where the requested remixer is missing on iTunes', () => {
    // Regression: MYRNE remix mapped by stats.fm to the non-remix original by Yellow Claw, CORSAK & Julia Wu
    expect(
      verifyHydratedTrackMatch(
        { title: 'Take Me Back', artist: 'Yellow Claw, CORSAK & Julia Wu' },
        'MYRNE',
        'Take Me Back (MYRNE Remix)',
      ),
    ).toBe(false)

    // True remix crediting MYRNE in title passes
    expect(
      verifyHydratedTrackMatch(
        { title: 'Take Me Back (MYRNE Remix)', artist: 'Yellow Claw, CORSAK & Julia Wu' },
        'MYRNE',
        'Take Me Back (MYRNE Remix)',
      ),
    ).toBe(true)

    // iTunes scorer also rejects non-remix original when a remix was explicitly requested
    expect(
      scoreItunesCandidate(
        {
          trackId: 123,
          trackName: 'Take Me Back',
          artistName: 'Yellow Claw, CORSAK & Julia Wu',
          previewUrl: 'https://example.com/a.m4a',
        },
        'Yellow Claw',
        'Take Me Back (MYRNE Remix)',
      ),
    ).toBeLessThan(0)
  })

  it('disambiguates homonym artists like EDM RIOT vs 1980s metal Riot using group genre context', () => {
    const riotCandidates = [
      {
        id: 16536,
        name: 'Riot',
        followers: 118412,
        genres: ['speed metal', 'heavy metal', 'power metal', 'metal', 'rock', 'glam metal', 'dubstep'],
      },
      { id: 16488884, name: 'RIOT', followers: 0, genres: ['dance'] },
      { id: 54363, name: 'RIOT', followers: 111067, genres: ['dubstep', 'deathstep', 'riddim', 'dance'] },
    ]

    const edmGroupGenres = new Map([
      ['dubstep', 25],
      ['edm', 40],
      ['dance', 35],
      ['riddim', 10],
      ['future bass', 20],
    ])
    expect(pickBestStatsFmArtistCandidate('RIOT', riotCandidates, edmGroupGenres)?.id).toBe(54363)

    const metalGroupGenres = new Map([
      ['heavy metal', 20],
      ['speed metal', 15],
      ['power metal', 15],
      ['metal', 30],
      ['rock', 25],
    ])
    expect(pickBestStatsFmArtistCandidate('Riot', riotCandidates, metalGroupGenres)?.id).toBe(16536)
  })

  it('round-trips compact config-only v2 #l= links without embedding track IDs', () => {
    const droeloeConfig = {
      version: 2 as const,
      source: 'artists' as const,
      name: 'DROELOE',
      seed: 987654,
      weeks: 12,
      cutoffTs: 1796601600,
      maxTracks: 1000,
      users: ['DROELOE'],
    }
    const token = encodeLiveLobby(droeloeConfig)
    // Config-only link stays tiny regardless of how many tracks the artist has
    expect(token.length).toBeLessThan(120)
    const decoded = decodeLiveLobby(token)
    expect(decoded.source).toBe('artists')
    expect(decoded.name).toBe('DROELOE')
    expect(decoded.seed).toBe(987654)
    expect(decoded.cutoffTs).toBe(1796601600)
    expect(decoded.users).toEqual(['DROELOE'])

    const statsFmConfig = {
      version: 2 as const,
      source: 'statsfm' as const,
      name: 'Friday Crew',
      seed: 424242,
      weeks: 12,
      cutoffTs: 1796601600,
      maxTracks: 120,
      users: ['alice', 'bob', 'carol'],
    }
    const sfDecoded = decodeLiveLobby(encodeLiveLobby(statsFmConfig))
    expect(sfDecoded.source).toBe('statsfm')
    expect(sfDecoded.users).toEqual(['alice', 'bob', 'carol'])
  })

  it('excludes live, livestream, unplugged, medley, and demo tracks without dropping studio songs with Live in the title', () => {
    // Live / livestream / unplugged / medley / demo clutter must be excluded
    expect(isExcludedArtistTrack('Midwest Indigo (Live in Columbus)', 'Supercycle (Live)')).toBe(true)
    expect(isExcludedArtistTrack('Downstairs (Live in London)', 'Supercycle (Live)')).toBe(true)
    expect(isExcludedArtistTrack('One (Milky) Way [Live in London]', 'Supercycle (Live)')).toBe(true)
    expect(isExcludedArtistTrack('Ode to Sleep - Live from SXSW')).toBe(true)
    expect(isExcludedArtistTrack('Stressed Out (MTV Unplugged) [Live]', 'MTV Unplugged (Live)')).toBe(true)
    expect(isExcludedArtistTrack('The Outside', 'Scaled And Icy (Livestream Version)')).toBe(true)
    expect(isExcludedArtistTrack('Choker/Stressed Out/Migraine/Morph', 'Scaled And Icy (Livestream Version)')).toBe(true)
    expect(isExcludedArtistTrack('Strange Thing (Demo)', 'Definitely Maybe')).toBe(true)
    expect(isExcludedArtistTrack('Midwest Indigo (Karaoke Version)', 'Pristine Karaoke')).toBe(true)

    // Studio tracks containing "Live" as part of the song title and official remixes must stay
    expect(isExcludedArtistTrack('Midwest Indigo', 'Clancy')).toBe(false)
    expect(isExcludedArtistTrack('Downstairs', 'Breach')).toBe(false)
    expect(isExcludedArtistTrack('Long Live', "Speak Now (Taylor's Version)")).toBe(false)
    expect(isExcludedArtistTrack('Live Forever', 'Definitely Maybe')).toBe(false)
    expect(isExcludedArtistTrack('Live and Let Die', 'Wingspan')).toBe(false)
    expect(isExcludedArtistTrack('Live Your Life (feat. Rihanna)', 'Paper Trail')).toBe(false)
    expect(
      isExcludedArtistTrack('Take Me Back (MYRNE Remix)', 'Take Me Back (Remixes)', {
        durationMs: 210_000,
        expectedArtist: 'MYRNE',
      }),
    ).toBe(false)
    expect(
      isExcludedArtistTrack('Harleys In Hawaii (Win and Woo Remix)', 'Single', {
        durationMs: 195_000,
        expectedArtist: 'Win and Woo',
      }),
    ).toBe(false)
    expect(isExcludedArtistTrack('The Outside', 'Scaled And Icy')).toBe(false)

    // Short intros/interludes, non-song soundtrack cues, and third-party remixes must be excluded
    expect(
      isExcludedArtistTrack('Concert Intro', 'Sky: Concert in the Light (Original Game Soundtrack)', {
        durationMs: 67_000,
        primaryGenre: 'Video Game',
        expectedArtist: 'AURORA',
      }),
    ).toBe(true)
    expect(
      isExcludedArtistTrack('The Forbidden Fruits Of Eden', 'The Gods We Can Touch', {
        durationMs: 40_000,
        primaryGenre: 'Pop',
        expectedArtist: 'AURORA',
      }),
    ).toBe(true)
    expect(
      isExcludedArtistTrack('Cure For Me (Vintage Culture Extended Remix)', 'Single', {
        durationMs: 329_000,
        expectedArtist: 'AURORA',
      }),
    ).toBe(true)
    expect(
      isExcludedArtistTrack('New Blood (feat. Boy Matthews) [Myon Summer Of Love Mix]', 'Single', {
        durationMs: 240_000,
        expectedArtist: 'Gryffin',
      }),
    ).toBe(true)
    expect(
      isExcludedArtistTrack('A Soul With No King - Remix', 'Single', {
        durationMs: 315_000,
        expectedArtist: 'AURORA',
      }),
    ).toBe(true)
    expect(
      isExcludedArtistTrack("All Too Well (10 Minute Version) [Taylor's Version]", 'Red', {
        durationMs: 613_000,
        expectedArtist: 'Taylor Swift',
      }),
    ).toBe(false)
  })

  it('detects leading silence with a low threshold while preserving genuine fade-ins', () => {
    const sr = 8000
    const makeBuf = (seconds: number) => new Float32Array(sr * seconds)

    // 1. Track starting immediately at t=0 -> no trim
    const immediate = makeBuf(30)
    immediate.fill(0.4)
    expect(findLeadingSilenceOffset([immediate], sr)).toBe(0)

    // 2. Dead digital silence for 1.57s (like AURORA - Awakening) -> trims to 1.55s (20ms attack cushion)
    const leadingSilence = makeBuf(30)
    for (let i = Math.floor(1.57 * sr); i < leadingSilence.length; i++) {
      leadingSilence[i] = 0.25
    }
    expect(findLeadingSilenceOffset([leadingSilence], sr)).toBe(1.55)

    // 3. Gentle fade-in starting from t=0 (ramps 0 -> 0.5 over 3s) crosses -52 dBFS at ~15ms -> preserved at 0
    const fadeIn = makeBuf(30)
    for (let i = 0; i < 3 * sr; i++) {
      fadeIn[i] = (i / (3 * sr)) * 0.5
    }
    for (let i = 3 * sr; i < fadeIn.length; i++) fadeIn[i] = 0.5
    expect(findLeadingSilenceOffset([fadeIn], sr)).toBe(0)

    // 4. Stereo: silent left channel, right channel starts at 0.60s -> trims to 0.58s
    const left = makeBuf(30)
    const right = makeBuf(30)
    for (let i = Math.floor(0.6 * sr); i < right.length; i++) right[i] = 0.1
    expect(findLeadingSilenceOffset([left, right], sr)).toBe(0.58)

    // 5. Completely silent buffer -> safely returns 0 instead of jumping into the clip
    const allZero = makeBuf(30)
    expect(findLeadingSilenceOffset([allZero], sr)).toBe(0)
  })
})
