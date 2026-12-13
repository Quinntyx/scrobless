# Scrobless

A static, browser-only music guessing game modeled after Songless that pulls its track pool from Last.fm scrobble history instead of global pop charts.

## How it works

You get 5 tries to guess a song from its opening preview clip, unlocking `0.1s`, `0.5s`, `2s`, `7s`, and `15s` as you skip or miss.

- **Green:** exact track match (same track ID, or matching title and artist after stripping remaster/feature suffixes).
- **Yellow:** at least one contributing artist overlaps with the real track (collaborators and `feat.` credits are parsed on both sides).
- **Red:** no overlap.
- **Gray:** skipped to hear more of the clip.

Tracks are sorted into five tabs matching Songless: `Top Hits`, `Pop`, `Rock`, `Hip Hop`, and `EDM`.

## Friend lobbies without a server

Scrobless has no backend. You paste up to 16 Last.fm usernames in the group builder, pick a historical window, and Scrobless fetches completed historical weekly charts (`user.getWeeklyChartList` and `user.getWeeklyTrackChart` strictly ending on or before the last completed UTC Sunday) so new scrobbles do not change the lobby's song pool.

It matches each track against the iTunes Search API for playable `.m4a` previews and packs the lobby name, seed, cutoff timestamp, usernames, track IDs, genre masks, and per-track listener bitmasks into a compressed `#c=...` join link (friends opening a `#c=...` link do not need a Last.fm API key).

When a player opens a join link, Scrobless saves that lobby into `localStorage` and strips the hash back to the base URL. After joining once, you can open Scrobless directly each day and click through every lobby you belong to from the lobby bar.

Both **Daily Challenge** (including the previous 7 days) and **Unlimited Mode** compute each game's track directly in O(1) time using a keyed cycle-walking Feistel permutation seeded by `(lobbySeed, genre, YYYY-MM-DD, cycle)`, so jumping straight to game 500 does not step through 499 earlier PRNG outputs or shuffle the pool while still avoiding repeats within each pass. Daily results and the current day's endless round index are stored in `localStorage` (with a cookie mirror for endless round counts) so reloading keeps devices in the same lobby on the same sequence of songs.

## Running locally

```bash
npm install
npm run dev
```

To pre-fill a read-only Last.fm API key at build time (optional; creators can also paste one in the UI or import a Last.fm CSV / `Artist - Track` list without a key):

```bash
VITE_LASTFM_API_KEY=your_key npm run build
```

The production build in `dist/` uses relative asset paths (`base: './'`) and runs on any static host.

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
