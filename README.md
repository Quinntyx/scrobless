# Scrobless

A static, browser-only music guessing game modeled after Songless that pulls its songs from your friend group's listening history instead of global pop charts.

## How it works

You get 5 tries to guess a song from its opening preview clip, unlocking `0.1s`, `0.5s`, `2s`, `7s`, and `15s` as you skip or miss.

- **Green:** exact track match (same track ID, or matching title and artist after stripping remaster/feature suffixes).
- **Yellow:** at least one contributing artist overlaps with the real track (collaborators and `feat.` credits are parsed on both sides).
- **Red:** no overlap.
- **Gray:** skipped to hear more of the clip.

Tracks are sorted into five tabs matching Songless: `Top Hits`, `Pop`, `Rock`, `Hip Hop`, and `EDM`.

## Friend groups without a server or API keys

Scrobless runs completely static in the browser. Click the group icon, list your friends, and click **Make Group**:

- **stats.fm (default, no API key):** enter Spotify/Apple Music `stats.fm` usernames. Scrobless fetches completed historical listening history ending at the last UTC Sunday and maps Apple Music preview IDs and artist genres directly.
- **ListenBrainz (no API key):** enter ListenBrainz usernames to pull public listening stats.
- **Artists (no accounts needed):** enter favorite artists and Scrobless builds a group pool from their top tracks.
- **Last.fm (optional at deploy time):** if you set `VITE_LASTFM_API_KEY` when building the site, Last.fm appears as a one-click tab using completed weekly charts (`user.getWeeklyChartList` and `user.getWeeklyTrackChart`) with no key prompt for users.

Creating a group generates a compressed `#c=...` invite link containing the lobby name, seed, members, track IDs, genre masks, and per-track listener bitmasks. When a friend opens that link once, Scrobless saves the group in `localStorage` and strips the hash back to the base URL, so you can bookmark the site and click through all your joined groups each day.

Both **Daily Challenge** (including the previous 7 days) and **Unlimited Mode** compute each game's track in O(1) time via a keyed cycle-walking Feistel permutation seeded by `(lobbySeed, genre, YYYY-MM-DD, cycle)`. Daily results and today's endless round index persist in `localStorage` (with a cookie mirror for endless counts) so devices stay synced across reloads.

## Running locally

```bash
npm install
npm run dev
```

To enable the Last.fm source tab without asking players for a key:

```bash
VITE_LASTFM_API_KEY=your_key npm run build
```

The production build in `dist/` uses relative asset paths (`base: './'`) and deploys to any static host.

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
```
