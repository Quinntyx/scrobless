import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'
import { encodeChallenge } from './lib/magicLink'
import { GENRE_BITS } from './lib/genres'
import { feistelPermute, getCycleSeed, getLocalDateKey, offsetDateKey } from './lib/prng'
import type { ChallengePayload } from './types'

const MOCK_TRACKS = [
  {
    trackId: 1762656732,
    trackName: 'Die With A Smile',
    artistName: 'Lady Gaga & Bruno Mars',
    collectionName: 'Die With A Smile - Single',
    artworkUrl100: 'https://example.com/art1.jpg',
    previewUrl: 'https://example.com/preview1.m4a',
    primaryGenreName: 'Pop',
  },
  {
    trackId: 576670459,
    trackName: 'Just the Way You Are',
    artistName: 'Bruno Mars',
    collectionName: 'Doo-Wops & Hooligans',
    artworkUrl100: 'https://example.com/art2.jpg',
    previewUrl: 'https://example.com/preview2.m4a',
    primaryGenreName: 'Pop',
  },
  {
    trackId: 1050204626,
    trackName: 'Photograph',
    artistName: 'Ed Sheeran',
    collectionName: 'x',
    artworkUrl100: 'https://example.com/art3.jpg',
    previewUrl: 'https://example.com/preview3.m4a',
    primaryGenreName: 'Pop',
  },
]

describe('Scrobless UI & Lobby Join Flow', () => {
  beforeEach(() => {
    window.localStorage.clear()
    document.cookie = 'scrobless_endless_sync=; Max-Age=0; Path=/'
    window.history.replaceState(null, '', '/')

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('itunes.apple.com/lookup')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ resultCount: MOCK_TRACKS.length, results: MOCK_TRACKS }),
          } as Response
        }
        if (url.includes('itunes.apple.com/search')) {
          if (url.toLowerCase().includes('uncharted')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                resultCount: 1,
                results: [
                  {
                    trackId: 390814925,
                    trackName: 'Uncharted',
                    artistName: 'Sara Bareilles',
                    collectionName: 'Kaleidoscope Heart',
                    artworkUrl100: 'https://example.com/uncharted.jpg',
                    previewUrl: 'https://example.com/uncharted.m4a',
                    primaryGenreName: 'Pop',
                  },
                ],
              }),
            } as Response
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ resultCount: MOCK_TRACKS.length, results: MOCK_TRACKS }),
          } as Response
        }
        return { ok: false, status: 404, json: async () => ({}) } as Response
      }),
    )

    vi.stubGlobal(
      'Audio',
      class MockAudio {
        preload = 'auto'
        src = ''
        paused = true
        currentTime = 0
        pause() {
          this.paused = true
        }
        play() {
          this.paused = false
          return Promise.resolve()
        }
        addEventListener() {}
        removeEventListener() {}
      },
    )
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('joins a lobby from a magic link, persists it to localStorage, strips the hash, and plays progressive skips', async () => {
    const lobbyPayload: ChallengePayload = {
      version: 1,
      name: 'Test Friend Lobby',
      seed: 123456,
      period: 'weeks12',
      cutoffTs: 1796601600,
      users: ['alice', 'bob'],
      tracks: [
        { id: 1762656732, genreMask: GENRE_BITS.pop, listenerMask: 0b11 },
        { id: 576670459, genreMask: GENRE_BITS.pop, listenerMask: 0b01 },
        { id: 1050204626, genreMask: GENRE_BITS.pop, listenerMask: 0b10 },
      ],
    }

    const token = encodeChallenge(lobbyPayload)
    window.history.replaceState(null, '', `/#c=${token}`)

    render(<App />)

    // Join link should be stripped back to clean base URL and lobby saved into switcher
    await waitFor(() => {
      expect(window.location.hash).toBe('')
      expect(screen.getByRole('button', { name: /Test Friend Lobby/i })).toBeInTheDocument()
    })

    // Initial unlocked duration starts at 0.1 seconds
    expect(screen.getByText('0.1 seconds')).toBeInTheDocument()

    // Skip unlocks 0.5 seconds, then 2 seconds
    fireEvent.click(screen.getByRole('button', { name: /Skip/i }))
    expect(screen.getByText('0.5 seconds')).toBeInTheDocument()
    expect(screen.getByText('Skipped')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Skip/i }))
    expect(screen.getByText('2 seconds')).toBeInTheDocument()

    // Start playing 2s snippet and skip mid-play -> playback stays active seamlessly into 7s
    fireEvent.click(screen.getByRole('button', { name: /Play snippet/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Pause snippet/i })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /Skip/i }))
    expect(screen.getByText('7 seconds')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Pause snippet/i })).toBeInTheDocument()

    // Reloading on base URL without hash restores the saved lobby and skips automatically
    cleanup()
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Test Friend Lobby/i })).toBeInTheDocument()
      expect(screen.getByText('7 seconds')).toBeInTheDocument()
    })

    // Switching to Global and reloading stays on Global (does not snap back to Test Friend Lobby)
    fireEvent.click(screen.getByRole('button', { name: /^Global$/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Global$/i })).toHaveAttribute('aria-pressed', 'true')
    })
    cleanup()
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Global$/i })).toHaveAttribute('aria-pressed', 'true')
    })
  })

  it('evaluates red, yellow, and green guesses strictly from pool autocomplete and keeps Endless round across reload', async () => {
    // Pick a deterministic seed where Die With A Smile (highest ID -> sorted index 2) is today's daily pick
    const todayKey = getLocalDateKey()
    let seedForDieWithASmile = 1
    for (let s = 1; s < 5000; s++) {
      if (feistelPermute(0, 3, getCycleSeed(s, 'top', todayKey, 0)) === 2) {
        seedForDieWithASmile = s
        break
      }
    }

    const poolLobby: ChallengePayload = {
      version: 1,
      name: 'Color Check Lobby',
      seed: seedForDieWithASmile,
      period: 'weeks12',
      cutoffTs: 1796601600,
      users: ['alice'],
      tracks: [
        { id: 576670459, genreMask: GENRE_BITS.pop, listenerMask: 0b1 },
        { id: 1050204626, genreMask: GENRE_BITS.pop, listenerMask: 0b1 },
        { id: 1762656732, genreMask: GENRE_BITS.pop, listenerMask: 0b1 },
      ],
    }

    const token = encodeChallenge(poolLobby)
    window.history.replaceState(null, '', `/#c=${token}`)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Search by title or artist/i)).toBeInTheDocument()
    })

    const input = screen.getByPlaceholderText(/Search by title or artist/i)

    // Searching a track NOT in the pool should show no external spam results
    fireEvent.change(input, { target: { value: 'CheerMusicPro' } })
    expect(screen.getByText(/No songs in this pool match/i)).toBeInTheDocument()

    // 1) Red guess (Ed Sheeran - Photograph)
    fireEvent.change(input, { target: { value: 'Photograph' } })
    const photoOpt = await screen.findByRole('option', { name: /Photograph/i })
    fireEvent.click(photoOpt)
    fireEvent.click(screen.getByRole('button', { name: /^Submit$/i }))
    expect(screen.getByText('Photograph - Ed Sheeran').closest('.guess-row')).toHaveClass('red')

    // 2) Yellow guess (Bruno Mars overlaps with Lady Gaga & Bruno Mars)
    fireEvent.change(input, { target: { value: 'Just the Way' } })
    const brunoOpt = await screen.findByRole('option', { name: /Just the Way You Are/i })
    fireEvent.click(brunoOpt)
    fireEvent.click(screen.getByRole('button', { name: /^Submit$/i }))
    expect(screen.getByText('Just the Way You Are - Bruno Mars').closest('.guess-row')).toHaveClass('yellow')

    // 3) Green guess (Die With A Smile) on attempt #3 -> marker stays at 2 seconds (not 15 seconds!)
    fireEvent.change(input, { target: { value: 'Die With' } })
    const winOpt = await screen.findByRole('option', { name: /Die With A Smile/i })
    fireEvent.click(winOpt)
    fireEvent.click(screen.getByRole('button', { name: /^Submit$/i }))
    expect(screen.getByText('Die With A Smile - Lady Gaga & Bruno Mars').closest('.guess-row')).toHaveClass('green')
    expect(screen.getByText('2 seconds')).toBeInTheDocument()
    expect(screen.queryByText('15 seconds')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Share$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Results$/i })).toBeInTheDocument()

    // Switch to Unlimited Mode -> URL updates to /unlimited and reload stays in Unlimited Mode on round #3
    fireEvent.click(screen.getByRole('button', { name: /Unlimited Mode/i }))
    expect(window.location.pathname).toBe('/unlimited')
    const round3Btn = await screen.findByTitle('Endless Round #3')
    fireEvent.click(round3Btn)
    expect(document.cookie).toContain('scrobless_endless_sync=')

    cleanup()
    render(<App />)
    await waitFor(() => {
      expect(screen.getByTitle('Endless Round #3')).toHaveClass('selected')
      expect(screen.getByRole('button', { name: /Daily Challenge/i })).toBeInTheDocument()
    })
  })

  it('replaces typed names with inline chips on Enter and removes with Backspace', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^New Group$/i }).length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByRole('button', { name: /^New Group$/i })[0])
    const composer = screen.getByPlaceholderText(/Type a username and press Enter/i)

    fireEvent.change(composer, { target: { value: 'sjoerd' } })
    fireEvent.keyDown(composer, { key: 'Enter' })
    expect(screen.getByText('@sjoerd')).toBeInTheDocument()
    expect(composer).toHaveValue('')

    fireEvent.change(composer, { target: { value: 'alex' } })
    fireEvent.keyDown(composer, { key: 'Enter' })
    expect(screen.getByText('@alex')).toBeInTheDocument()

    // Backspace on empty composer removes last chip
    fireEvent.keyDown(composer, { key: 'Backspace' })
    expect(screen.queryByText('@alex')).not.toBeInTheDocument()
    expect(screen.getByText('@sjoerd')).toBeInTheDocument()
  })

  it('reveals the track inline and opens Results when giving up', async () => {
    const singleLobby: ChallengePayload = {
      version: 1,
      name: 'Give Up Test',
      seed: 123,
      period: 'weeks12',
      cutoffTs: 1796601600,
      users: ['alice'],
      tracks: [{ id: 1762656732, genreMask: GENRE_BITS.pop, listenerMask: 0b1 }],
    }
    window.history.replaceState(null, '', `/#c=${encodeChallenge(singleLobby)}`)

    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Skip/i })).toBeInTheDocument()
    })

    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole('button', { name: /Skip/i }))
    }
    fireEvent.click(screen.getByRole('button', { name: /^Give Up$/i }))

    // Results modal opens immediately AND inline reveal card shows the track
    expect(screen.getByRole('dialog', { name: /Round results/i })).toBeInTheDocument()
    expect(screen.getByLabelText('Answer reveal')).toHaveTextContent('Die With A Smile')
    expect(screen.getByLabelText('Answer reveal')).toHaveTextContent('Lady Gaga & Bruno Mars')
  })

  it('returns to the unresolved active endless round when clicking Next from an earlier round', async () => {
    const lobby: ChallengePayload = {
      version: 1,
      name: 'Endless Next Test',
      seed: 555,
      period: 'weeks12',
      cutoffTs: 1796601600,
      users: ['alice'],
      tracks: [
        { id: 576670459, genreMask: GENRE_BITS.pop, listenerMask: 0b1 },
        { id: 1050204626, genreMask: GENRE_BITS.pop, listenerMask: 0b1 },
        { id: 1762656732, genreMask: GENRE_BITS.pop, listenerMask: 0b1 },
      ],
    }
    window.history.replaceState(null, '', `/#c=${encodeChallenge(lobby)}`)
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Unlimited Mode/i })).toBeInTheDocument()
    })

    // Enter Unlimited mode, finish round #1 (give up), advance to #2, skip once on #2
    fireEvent.click(screen.getByRole('button', { name: /Unlimited Mode/i }))
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByRole('button', { name: /Skip/i }))
    }
    fireEvent.click(screen.getByRole('button', { name: /^Give Up$/i }))

    // Click Next in Results modal -> goes to round #2
    fireEvent.click(screen.getAllByRole('button', { name: /^Next$/i })[0])
    expect(screen.getByTitle('Endless Round #2')).toHaveClass('selected')

    // Skip once on #2 (leaving #2 unresolved), then click back to #1
    fireEvent.click(screen.getByRole('button', { name: /Skip/i }))
    expect(screen.getByText('0.5 seconds')).toBeInTheDocument()
    fireEvent.click(screen.getByTitle('Endless Round #1'))
    expect(screen.getByTitle('Endless Round #1')).toHaveClass('selected')

    // Clicking Next from #1 should return to unresolved #2 (NOT skip to #3)
    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }))
    expect(screen.getByTitle('Endless Round #2')).toHaveClass('selected')
    expect(screen.getByText('0.5 seconds')).toBeInTheDocument()
  })

  it('scrolls the day and endless strips with arrows, opens the month calendar, and allows full catalog search in Global', async () => {
    const todayKey = getLocalDateKey()
    const fiveDaysAgo = offsetDateKey(todayKey, -5)
    const yesterday = offsetDateKey(todayKey, -1)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByPlaceholderText(/Search by title or artist/i)).toBeInTheDocument()
    })

    // Global search queries the broader catalog so popular songs like Uncharted can be picked
    const input = screen.getByPlaceholderText(/Search by title or artist/i)
    fireEvent.change(input, { target: { value: 'Uncharted' } })
    const unchartedOpt = await screen.findByRole('option', { name: /Uncharted/i })
    expect(unchartedOpt).toHaveTextContent('Sara Bareilles')
    fireEvent.click(unchartedOpt)
    expect(screen.getByRole('button', { name: /^Submit$/i })).not.toBeDisabled()

    // Daily strip arrows: right arrow disabled at today, left arrow shifts window back to reveal older dates
    const earlierDaysBtn = screen.getByRole('button', { name: /Scroll to earlier days/i })
    const laterDaysBtn = screen.getByRole('button', { name: /Scroll to later days/i })
    expect(laterDaysBtn).toBeDisabled()
    expect(screen.queryByTitle(`Daily challenge for ${fiveDaysAgo}`)).not.toBeInTheDocument()

    fireEvent.click(earlierDaysBtn)
    expect(screen.getByTitle(`Daily challenge for ${fiveDaysAgo}`)).toBeInTheDocument()
    expect(laterDaysBtn).not.toBeDisabled()

    // Clicking the month badge opens a real calendar dialog and lets you pick a day
    fireEvent.click(screen.getByRole('button', { name: /Open calendar/i }))
    const calDialog = screen.getByRole('dialog', { name: /Pick a daily challenge date/i })
    expect(calDialog).toBeInTheDocument()
    fireEvent.click(screen.getByTitle(`Play ${yesterday}`))
    expect(screen.queryByRole('dialog', { name: /Pick a daily challenge date/i })).not.toBeInTheDocument()
    expect(screen.getByTitle(`Daily challenge for ${yesterday}`)).toHaveClass('selected')

    // Endless strip arrows: left arrow disabled at round 1, right arrow reveals further rounds
    fireEvent.click(screen.getByRole('button', { name: /Unlimited Mode/i }))
    const earlierRoundsBtn = screen.getByRole('button', { name: /Scroll to earlier rounds/i })
    const laterRoundsBtn = screen.getByRole('button', { name: /Scroll to later rounds/i })
    expect(earlierRoundsBtn).toBeDisabled()
    expect(screen.queryByTitle('Endless Round #7')).not.toBeInTheDocument()

    fireEvent.click(laterRoundsBtn)
    expect(screen.getByTitle('Endless Round #7')).toBeInTheDocument()
    expect(earlierRoundsBtn).not.toBeDisabled()
  })

  it('supports keyboard shortcuts: S to skip, Tab to focus guess bar, and Enter on score screen to advance', async () => {
    const todayKey = getLocalDateKey()

    render(<App />)

    const searchInput = await screen.findByPlaceholderText(/Search by title or artist/i)
    expect(screen.getByText('0.1 seconds')).toBeInTheDocument()

    // Pressing S outside an input skips
    fireEvent.keyDown(window, { key: 's' })
    expect(screen.getByText('0.5 seconds')).toBeInTheDocument()

    // Pressing Tab focuses the guess bar
    expect(document.activeElement).not.toBe(searchInput)
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(searchInput)

    // Pressing S while focused inside the guess bar does NOT skip
    fireEvent.keyDown(searchInput, { key: 's' })
    expect(screen.getByText('0.5 seconds')).toBeInTheDocument()

    // Pressing Escape inside the guess bar blurs it, so S works again
    fireEvent.keyDown(searchInput, { key: 'Escape' })
    expect(document.activeElement).not.toBe(searchInput)

    // Skip remaining attempts with S -> Results modal opens
    for (let i = 0; i < 4; i++) {
      fireEvent.keyDown(window, { key: 's' })
    }
    expect(screen.getByRole('dialog', { name: /Round results/i })).toBeInTheDocument()

    // Pressing Enter on the Daily score screen advances to the next section (Pop) on the same day, NOT yesterday
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.queryByRole('dialog', { name: /Round results/i })).not.toBeInTheDocument()
    expect(screen.getByTitle(`Daily challenge for ${todayKey}`)).toHaveClass('selected')
    expect(screen.getByRole('button', { name: /^Pop$/i })).toHaveAttribute('aria-pressed', 'true')

    // Switch to Unlimited mode, finish round #1 with S, press Enter on score modal -> advances to #2
    fireEvent.click(screen.getByRole('button', { name: /Unlimited Mode/i }))
    expect(screen.getByTitle('Endless Round #1')).toHaveClass('selected')
    for (let i = 0; i < 5; i++) {
      fireEvent.keyDown(window, { key: 's' })
    }
    expect(screen.getByRole('dialog', { name: /Round results/i })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.queryByRole('dialog', { name: /Round results/i })).not.toBeInTheDocument()
    expect(screen.getByTitle('Endless Round #2')).toHaveClass('selected')

    // Finish round #2, close Results modal with Escape, then press Enter on resolved main view -> advances to #3
    for (let i = 0; i < 5; i++) {
      fireEvent.keyDown(window, { key: 's' })
    }
    expect(screen.getByRole('dialog', { name: /Round results/i })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: /Round results/i })).not.toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.getByTitle('Endless Round #3')).toHaveClass('selected')
  })

  it('preserves New Group draft across accidental closes and blocks backdrop dismissal with unsaved chips', async () => {
    render(<App />)
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^New Group$/i }).length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByRole('button', { name: /^New Group$/i })[0])
    fireEvent.click(screen.getByRole('button', { name: /^Artists$/i }))
    const composer = screen.getByPlaceholderText(/Type an artist and press Enter/i)
    fireEvent.change(composer, { target: { value: 'DROELOE' } })
    fireEvent.keyDown(composer, { key: 'Enter' })
    fireEvent.change(composer, { target: { value: 'San Holo' } })
    fireEvent.keyDown(composer, { key: 'Enter' })
    expect(screen.getByText('DROELOE')).toBeInTheDocument()
    expect(screen.getByText('San Holo')).toBeInTheDocument()

    // Clicking the modal backdrop with unsaved chips must NOT close/wipe the modal
    const dialog = screen.getByRole('dialog', { name: /New group/i })
    fireEvent.click(dialog)
    expect(screen.getByRole('dialog', { name: /New group/i })).toBeInTheDocument()
    expect(screen.getByText('DROELOE')).toBeInTheDocument()

    // Intentionally closing via X and reopening restores the saved draft
    fireEvent.click(screen.getByRole('button', { name: /^Close$/i }))
    expect(screen.queryByRole('dialog', { name: /New group/i })).not.toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: /^New Group$/i })[0])
    expect(screen.getByText('DROELOE')).toBeInTheDocument()
    expect(screen.getByText('San Holo')).toBeInTheDocument()
  })

  it('scrolls the autocomplete dropdown container when navigating past visible options with ArrowDown/ArrowUp', async () => {
    render(<App />)
    const searchInput = await screen.findByPlaceholderText(/Search by title or artist/i)

    // Query a common letter that yields 10+ candidates in Global
    fireEvent.change(searchInput, { target: { value: 'a' } })
    const listbox = screen.getByRole('listbox')
    const options = screen.getAllByRole('option')
    expect(options.length).toBeGreaterThanOrEqual(8)

    // Stub scroll container geometry (260px viewport, each option 52px tall -> 5 fit in view)
    Object.defineProperty(listbox, 'clientHeight', { value: 260, configurable: true })
    options.forEach((opt, idx) => {
      Object.defineProperty(opt, 'offsetParent', { value: listbox, configurable: true })
      Object.defineProperty(opt, 'offsetTop', { value: idx * 52, configurable: true })
      Object.defineProperty(opt, 'offsetHeight', { value: 52, configurable: true })
    })
    listbox.scrollTop = 0

    // ArrowDown 6 times -> index 6 (top=312, bottom=364) exceeds 260 -> scrollTop moves to 104
    for (let i = 0; i < 6; i++) {
      fireEvent.keyDown(searchInput, { key: 'ArrowDown' })
    }
    expect(options[6]).toHaveAttribute('aria-selected', 'true')
    expect(listbox.scrollTop).toBe(104)

    // ArrowUp 6 times -> index 0 (top=0) is above scrollTop -> scrollTop scrolls back to 0
    for (let i = 0; i < 6; i++) {
      fireEvent.keyDown(searchInput, { key: 'ArrowUp' })
    }
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    expect(listbox.scrollTop).toBe(0)

    // ArrowUp once more wraps to the last item and scrolls the dropdown to the bottom
    fireEvent.keyDown(searchInput, { key: 'ArrowUp' })
    const lastIdx = options.length - 1
    expect(options[lastIdx]).toHaveAttribute('aria-selected', 'true')
    expect(listbox.scrollTop).toBe((lastIdx + 1) * 52 - 260)
  })

  it('advances Next in Daily mode across sections and then into the next group on the same date', async () => {
    const todayKey = getLocalDateKey()
    // Join a custom group via magic link, then switch to Global and finish all Global sections
    const customPayload: ChallengePayload = {
      version: 2,
      name: 'EDM Squad',
      seed: 77777,
      period: 'overall',
      cutoffTs: 1765065600,
      users: ['DROELOE'],
      categories: ['Electronic'],
      tracks: [
        { id: 1762656732, genreMask: 1, listenerMask: 0 },
        { id: 576670459, genreMask: 1, listenerMask: 0 },
      ],
    }
    window.location.hash = `#c=${encodeChallenge(customPayload)}`

    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /EDM Squad/i })).toBeInTheDocument()
    })

    // Switch to Global
    fireEvent.click(screen.getByRole('button', { name: /Global/i }))
    expect(screen.getByRole('button', { name: /^Top Hits$/i })).toHaveAttribute('aria-pressed', 'true')

    // Complete all 5 Global tabs (Top Hits -> Pop -> Rock -> Hip Hop -> EDM) via Next
    const expectedOrder = ['Pop', 'Rock', 'Hip Hop', 'EDM']
    for (const nextTab of expectedOrder) {
      for (let i = 0; i < 5; i++) {
        fireEvent.keyDown(window, { key: 's' })
      }
      expect(screen.getByRole('dialog', { name: /Round results/i })).toBeInTheDocument()
      fireEvent.keyDown(window, { key: 'Enter' })
      expect(screen.getByRole('button', { name: new RegExp(`^${nextTab}$`, 'i') })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      expect(screen.getByTitle(`Daily challenge for ${todayKey}`)).toHaveClass('selected')
    }

    // Finish the last Global tab (EDM) -> hitting Next advances to the next group (EDM Squad) on todayKey!
    for (let i = 0; i < 5; i++) {
      fireEvent.keyDown(window, { key: 's' })
    }
    expect(screen.getByRole('dialog', { name: /Round results/i })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Enter' })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /EDM Squad/i })).toHaveClass('active')
    })
    expect(await screen.findByTitle(`Daily challenge for ${todayKey}`)).toHaveClass('selected')
  })

  it('resets date/round when clicking category tabs and prevents Space from re-toggling mode after clicking Unlimited Mode', async () => {
    const todayKey = getLocalDateKey()
    const yesterday = offsetDateKey(todayKey, -1)

    render(<App />)
    await waitFor(() => {
      expect(screen.getByTitle(`Daily challenge for ${yesterday}`)).toBeInTheDocument()
    })

    // Daily mode: select yesterday on Top Hits, then click Pop -> resets back to todayKey
    fireEvent.click(screen.getByTitle(`Daily challenge for ${yesterday}`))
    expect(screen.getByTitle(`Daily challenge for ${yesterday}`)).toHaveClass('selected')

    fireEvent.click(screen.getByRole('button', { name: /^Pop$/i }))
    expect(screen.getByRole('button', { name: /^Pop$/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTitle(`Daily challenge for ${todayKey}`)).toHaveClass('selected')

    // Click Unlimited Mode (simulate browser focusing the clicked button), then press Space -> stays in Unlimited mode
    const modeBtn = screen.getByRole('button', { name: /Unlimited Mode/i })
    modeBtn.focus()
    fireEvent.click(modeBtn)
    expect(screen.getByRole('button', { name: /Daily Challenge/i })).toBeInTheDocument()
    expect(document.activeElement).not.toBe(modeBtn)

    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    expect(screen.getByRole('button', { name: /Daily Challenge/i })).toBeInTheDocument()

    // In Unlimited mode: advance Pop to Round #2, inspect Round #1, then switch to Rock -> starts at Rock's Round #1,
    // and switching back to Pop resets to Pop's current Round #2
    for (let i = 0; i < 5; i++) {
      fireEvent.keyDown(window, { key: 's' })
    }
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(screen.getByTitle('Endless Round #2')).toHaveClass('selected')

    fireEvent.click(screen.getByTitle('Endless Round #1'))
    expect(screen.getByTitle('Endless Round #1')).toHaveClass('selected')

    fireEvent.click(screen.getByRole('button', { name: /^Rock$/i }))
    expect(screen.getByTitle('Endless Round #1')).toHaveClass('selected')

    fireEvent.click(screen.getByRole('button', { name: /^Pop$/i }))
    expect(screen.getByTitle('Endless Round #2')).toHaveClass('selected')
  })
})
