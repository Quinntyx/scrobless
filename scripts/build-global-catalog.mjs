#!/usr/bin/env node
/**
 * Builds the frozen Global song pool (`src/data/globalCatalog.json`) from:
 *   1. Original 39 starter hits
 *   2. stats.fm public Global Top Tracks charts (lifetime + months + weeks)
 *   3. stats.fm Global Top 80 Lifetime Artists' highest-popularity tracks
 *   4. Classic multi-decade Pop, Rock, Hip Hop, and EDM artists (via stats.fm) so every genre tab
 *      has 100+ iconic, recognizable songs across eras
 *
 * Every collected Apple Music track ID is verified via batched iTunes `/lookup?id=...` requests so
 * 100% of entries have a live previewUrl, artwork, releaseYear, and genreMask.
 */
import fs from 'node:fs'
import path from 'node:path'

const GENRE_BITS = {
  pop: 1 << 0,
  rock: 1 << 1,
  hiphop: 1 << 2,
  edm: 1 << 3,
}

const BANNED_SPAM_TERMS = [
  'karaoke',
  'originally performed by',
  'tribute to',
  'backing track',
  'instrumental version',
  'made famous by',
  'lullaby rendition',
  '8-bit',
  'piano tribute',
  'cover version',
  'soundalike',
  'ringtone',
  'live at ',
  ' - live',
  '(live)',
  'sped up',
  'slowed',
  'commentary',
  'interview',
  'podcast',
  'medley',
  'demo version',
  'acoustic version',
  'instrumental)',
  'a cappella',
  'acappella',
]

const ORIGINAL_GLOBAL_IDS = [
  { id: 1762656732, mask: GENRE_BITS.pop },
  { id: 1499378607, mask: GENRE_BITS.pop | GENRE_BITS.edm },
  { id: 1649434293, mask: GENRE_BITS.pop },
  { id: 1050204626, mask: GENRE_BITS.pop },
  { id: 576670459, mask: GENRE_BITS.pop },
  { id: 1752214923, mask: GENRE_BITS.pop },
  { id: 1450695739, mask: GENRE_BITS.pop },
  { id: 1538003843, mask: GENRE_BITS.pop | GENRE_BITS.edm },
  { id: 1615585008, mask: GENRE_BITS.pop },
  { id: 1468058171, mask: GENRE_BITS.pop },
  { id: 1440891171, mask: GENRE_BITS.rock },
  { id: 6781024437, mask: GENRE_BITS.rock },
  { id: 1440783625, mask: GENRE_BITS.rock },
  { id: 362133505, mask: GENRE_BITS.rock },
  { id: 663097965, mask: GENRE_BITS.rock },
  { id: 1533513537, mask: GENRE_BITS.rock },
  { id: 202272624, mask: GENRE_BITS.rock | GENRE_BITS.pop },
  { id: 273714640, mask: GENRE_BITS.rock },
  { id: 315844084, mask: GENRE_BITS.rock },
  { id: 1440882165, mask: GENRE_BITS.hiphop },
  { id: 1421658123, mask: GENRE_BITS.hiphop },
  { id: 1440903439, mask: GENRE_BITS.hiphop },
  { id: 1443160699, mask: GENRE_BITS.hiphop },
  { id: 1781353929, mask: GENRE_BITS.hiphop },
  { id: 1440871886, mask: GENRE_BITS.hiphop },
  { id: 1440860400, mask: GENRE_BITS.hiphop },
  { id: 1223060392, mask: GENRE_BITS.hiphop },
  { id: 1771719335, mask: GENRE_BITS.hiphop | GENRE_BITS.rock },
  { id: 1789446436, mask: GENRE_BITS.hiphop },
  { id: 1440787349, mask: GENRE_BITS.edm },
  { id: 697195462, mask: GENRE_BITS.edm },
  { id: 1813489559, mask: GENRE_BITS.edm },
  { id: 693226464, mask: GENRE_BITS.edm | GENRE_BITS.pop },
  { id: 1440861976, mask: GENRE_BITS.edm | GENRE_BITS.pop },
  { id: 1674217008, mask: GENRE_BITS.edm | GENRE_BITS.rock },
  { id: 1440862129, mask: GENRE_BITS.edm | GENRE_BITS.pop },
  { id: 6800831452, mask: GENRE_BITS.edm },
  { id: 617154366, mask: GENRE_BITS.edm | GENRE_BITS.pop },
  { id: 338349243, mask: GENRE_BITS.edm },
]

// Multi-decade iconic artists per genre to keep all 4 tabs deep & balanced (100+ songs each)
const ICONIC_GENRE_ARTISTS = [
  // Pop staples
  { name: 'Sara Bareilles', genre: 'pop', count: 4 },
  { name: 'Natasha Bedingfield', genre: 'pop', count: 3 },
  { name: 'Michael Jackson', genre: 'pop', count: 5 },
  { name: 'Whitney Houston', genre: 'pop', count: 3 },
  { name: 'ABBA', genre: 'pop', count: 4 },
  { name: 'Madonna', genre: 'pop', count: 4 },
  { name: 'Britney Spears', genre: 'pop', count: 4 },
  { name: 'Adele', genre: 'pop', count: 5 },
  { name: 'Rihanna', genre: 'pop', count: 5 },
  { name: 'Lady Gaga', genre: 'pop', count: 5 },
  { name: 'Katy Perry', genre: 'pop', count: 5 },
  { name: 'Bruno Mars', genre: 'pop', count: 5 },
  { name: 'Beyonce', genre: 'pop', count: 4 },
  { name: 'Justin Timberlake', genre: 'pop', count: 4 },
  { name: 'Dua Lipa', genre: 'pop', count: 4 },
  { name: 'Chappell Roan', genre: 'pop', count: 4 },
  { name: 'Olivia Rodrigo', genre: 'pop', count: 4 },
  { name: 'Carly Rae Jepsen', genre: 'pop', count: 3 },
  { name: 'Kelly Clarkson', genre: 'pop', count: 3 },
  { name: 'Miley Cyrus', genre: 'pop', count: 3 },
  { name: 'Maroon 5', genre: 'pop', count: 4 },
  { name: 'OneRepublic', genre: 'pop', count: 3 },
  { name: 'Sia', genre: 'pop', count: 3 },

  // Rock staples
  { name: 'Queen', genre: 'rock', count: 5 },
  { name: 'Fleetwood Mac', genre: 'rock', count: 5 },
  { name: 'The Beatles', genre: 'rock', count: 5 },
  { name: 'Led Zeppelin', genre: 'rock', count: 4 },
  { name: 'Pink Floyd', genre: 'rock', count: 4 },
  { name: 'AC/DC', genre: 'rock', count: 4 },
  { name: 'Nirvana', genre: 'rock', count: 4 },
  { name: 'Radiohead', genre: 'rock', count: 4 },
  { name: 'Red Hot Chili Peppers', genre: 'rock', count: 5 },
  { name: 'Green Day', genre: 'rock', count: 4 },
  { name: 'Linkin Park', genre: 'rock', count: 5 },
  { name: 'Coldplay', genre: 'rock', count: 5 },
  { name: 'The Killers', genre: 'rock', count: 4 },
  { name: 'Arctic Monkeys', genre: 'rock', count: 5 },
  { name: 'Foo Fighters', genre: 'rock', count: 4 },
  { name: 'Oasis', genre: 'rock', count: 4 },
  { name: 'The Strokes', genre: 'rock', count: 4 },
  { name: 'Paramore', genre: 'rock', count: 4 },
  { name: 'My Chemical Romance', genre: 'rock', count: 4 },
  { name: 'Fall Out Boy', genre: 'rock', count: 4 },
  { name: 'Blink-182', genre: 'rock', count: 4 },
  { name: 'Weezer', genre: 'rock', count: 4 },
  { name: 'Metallica', genre: 'rock', count: 4 },
  { name: 'Muse', genre: 'rock', count: 4 },
  { name: 'Tame Impala', genre: 'rock', count: 4 },
  { name: 'David Bowie', genre: 'rock', count: 4 },
  { name: 'Journey', genre: 'rock', count: 3 },
  { name: 'Bon Jovi', genre: 'rock', count: 3 },
  { name: 'Guns N\' Roses', genre: 'rock', count: 3 },
  { name: 'Eagles', genre: 'rock', count: 3 },
  { name: 'U2', genre: 'rock', count: 3 },
  { name: 'The Police', genre: 'rock', count: 3 },
  { name: 'The Cranberries', genre: 'rock', count: 3 },
  { name: 'Gorillaz', genre: 'rock', count: 4 },

  // Hip Hop staples
  { name: 'Eminem', genre: 'hiphop', count: 5 },
  { name: 'Kanye West', genre: 'hiphop', count: 5 },
  { name: 'Kendrick Lamar', genre: 'hiphop', count: 5 },
  { name: 'Drake', genre: 'hiphop', count: 5 },
  { name: 'Travis Scott', genre: 'hiphop', count: 5 },
  { name: 'OutKast', genre: 'hiphop', count: 4 },
  { name: 'Dr. Dre', genre: 'hiphop', count: 4 },
  { name: '50 Cent', genre: 'hiphop', count: 4 },
  { name: '2Pac', genre: 'hiphop', count: 4 },
  { name: 'The Notorious B.I.G.', genre: 'hiphop', count: 4 },
  { name: 'JAY-Z', genre: 'hiphop', count: 4 },
  { name: 'Snoop Dogg', genre: 'hiphop', count: 3 },
  { name: 'Nas', genre: 'hiphop', count: 3 },
  { name: 'Wu-Tang Clan', genre: 'hiphop', count: 3 },
  { name: 'Lil Wayne', genre: 'hiphop', count: 4 },
  { name: 'J. Cole', genre: 'hiphop', count: 4 },
  { name: 'Post Malone', genre: 'hiphop', count: 5 },
  { name: 'Tyler, The Creator', genre: 'hiphop', count: 4 },
  { name: 'Childish Gambino', genre: 'hiphop', count: 4 },
  { name: 'Kid Cudi', genre: 'hiphop', count: 4 },
  { name: 'Future', genre: 'hiphop', count: 4 },
  { name: 'Mac Miller', genre: 'hiphop', count: 4 },
  { name: 'MF DOOM', genre: 'hiphop', count: 3 },

  // EDM staples
  { name: 'Avicii', genre: 'edm', count: 6 },
  { name: 'Daft Punk', genre: 'edm', count: 6 },
  { name: 'Calvin Harris', genre: 'edm', count: 6 },
  { name: 'David Guetta', genre: 'edm', count: 5 },
  { name: 'Zedd', genre: 'edm', count: 5 },
  { name: 'deadmau5', genre: 'edm', count: 5 },
  { name: 'Skrillex', genre: 'edm', count: 5 },
  { name: 'Martin Garrix', genre: 'edm', count: 5 },
  { name: 'Swedish House Mafia', genre: 'edm', count: 4 },
  { name: 'The Chainsmokers', genre: 'edm', count: 5 },
  { name: 'Marshmello', genre: 'edm', count: 4 },
  { name: 'Kygo', genre: 'edm', count: 5 },
  { name: 'Porter Robinson', genre: 'edm', count: 5 },
  { name: 'Flume', genre: 'edm', count: 4 },
  { name: 'ODESZA', genre: 'edm', count: 4 },
  { name: 'Disclosure', genre: 'edm', count: 4 },
  { name: 'Fred again..', genre: 'edm', count: 5 },
  { name: 'Justice', genre: 'edm', count: 4 },
  { name: 'Eric Prydz', genre: 'edm', count: 4 },
  { name: 'Tiesto', genre: 'edm', count: 5 },
  { name: 'Alesso', genre: 'edm', count: 4 },
  { name: 'Galantis', genre: 'edm', count: 4 },
  { name: 'Alan Walker', genre: 'edm', count: 4 },
  { name: 'Major Lazer', genre: 'edm', count: 4 },
  { name: 'Clean Bandit', genre: 'edm', count: 4 },
  { name: 'Peggy Gou', genre: 'edm', count: 3 },
  { name: 'Bicep', genre: 'edm', count: 3 },
  { name: 'Kaytranada', genre: 'edm', count: 4 },
  { name: 'RUFUS DU SOL', genre: 'edm', count: 4 },
  { name: 'Illenium', genre: 'edm', count: 4 },
  { name: 'Madeon', genre: 'edm', count: 4 },
  { name: 'Dom Dolla', genre: 'edm', count: 3 },
  { name: 'John Summit', genre: 'edm', count: 3 },
  { name: 'Jamie xx', genre: 'edm', count: 3 },
  { name: 'The Prodigy', genre: 'edm', count: 3 },
  { name: 'The Chemical Brothers', genre: 'edm', count: 3 },
  { name: 'Pendulum', genre: 'edm', count: 3 },
]

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function cleanTitle(s) {
  return norm(String(s || '').replace(/\s*[([][^)\]]*[)\]]/g, ''))
}

function isSpam(title, artist) {
  const low = `${title} ${artist}`.toLowerCase()
  return BANNED_SPAM_TERMS.some((b) => low.includes(b))
}

function classifyGenreMask(primaryGenre = '', hintGenres = []) {
  const pg = primaryGenre.toLowerCase().trim()
  const hints = hintGenres.map((h) => h.toLowerCase().trim()).filter(Boolean)

  // Trust iTunes primaryGenre first so rock/hip-hop/pop artists never bleed into EDM via noisy sub-tags
  if (/(electronic|dance|house|techno|trance|dubstep|drum\s*&?\s*bass|jungle|garage|breakbeat|electronica)/i.test(pg)) {
    return GENRE_BITS.edm
  }
  if (/(hip[\s-]?hop|rap|trap)/i.test(pg)) {
    return GENRE_BITS.hiphop
  }
  if (/(rock|metal|punk|grunge|alternative|indie rock)/i.test(pg)) {
    return GENRE_BITS.rock
  }
  if (/(pop|r&b|soul|k-pop|j-pop|singer\/songwriter|motown|disco|funk|adult contemporary|latin)/i.test(pg)) {
    return GENRE_BITS.pop
  }

  // Fallback for Soundtrack / other primaryGenres using compound-safe hint tag checks
  let mask = 0
  for (const h of hints) {
    if (/\b(rap metal|nu metal|metal|garage rock|indie rock|punk|pop punk|britpop|grunge|rock)\b/.test(h)) {
      mask |= GENRE_BITS.rock
    } else if (/\b(hip[\s-]?hop|rap|trap|drill|grime|boom bap)\b/.test(h)) {
      mask |= GENRE_BITS.hiphop
    } else if (/\b(edm|electronic|dance|house|techno|trance|dubstep|drum and bass|drum & bass|dnb|uk garage|future bass|riddim|brostep|synthwave)\b/.test(h)) {
      mask |= GENRE_BITS.edm
    } else if (/\b(pop|r&b|soul|k-pop|j-pop|synthpop)\b/.test(h)) {
      mask |= GENRE_BITS.pop
    }
  }
  return mask || GENRE_BITS.pop
}

async function fetchJson(url, retries = 3) {
  for (let i = 0; i < retries; i++) {
    const res = await fetch(url)
    if (res.ok) return await res.json()
    if (res.status === 429 || res.status === 403 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 * (i + 1)))
      continue
    }
    return null
  }
  return null
}

const MUST_HAVE_CLASSICS = [
  { genre: 'pop', artist: 'Sara Bareilles', title: 'Uncharted' },
  { genre: 'pop', artist: 'Natasha Bedingfield', title: 'Unwritten' },
  { genre: 'pop', artist: 'Adele', title: 'Rolling in the Deep' },
  { genre: 'pop', artist: 'Lady Gaga', title: 'Bad Romance', extra: ['edm'] },
  { genre: 'pop', artist: 'Michael Jackson', title: 'Billie Jean' },
  { genre: 'pop', artist: 'Whitney Houston', title: 'I Wanna Dance with Somebody' },
  { genre: 'pop', artist: 'a-ha', title: 'Take On Me' },
  { genre: 'pop', artist: 'ABBA', title: 'Dancing Queen' },
  { genre: 'pop', artist: 'Britney Spears', title: 'Toxic' },
  { genre: 'pop', artist: 'Backstreet Boys', title: 'I Want It That Way' },
  { genre: 'pop', artist: 'Carly Rae Jepsen', title: 'Call Me Maybe' },
  { genre: 'pop', artist: 'Gotye', title: 'Somebody That I Used to Know' },
  { genre: 'pop', artist: 'Toto', title: 'Africa', extra: ['rock'] },
  { genre: 'pop', artist: 'Owl City', title: 'Fireflies', extra: ['edm'] },
  { genre: 'rock', artist: 'Queen', title: "Don't Stop Me Now" },
  { genre: 'rock', artist: 'Fleetwood Mac', title: 'The Chain' },
  { genre: 'rock', artist: 'Journey', title: "Don't Stop Believin'" },
  { genre: 'rock', artist: 'Bon Jovi', title: "Livin' on a Prayer" },
  { genre: 'rock', artist: "Guns N' Roses", title: "Sweet Child O' Mine" },
  { genre: 'rock', artist: 'AC/DC', title: 'Back in Black' },
  { genre: 'rock', artist: 'Eagles', title: 'Hotel California' },
  { genre: 'rock', artist: 'Oasis', title: 'Wonderwall' },
  { genre: 'rock', artist: 'Linkin Park', title: 'In the End' },
  { genre: 'rock', artist: 'Coldplay', title: 'Viva la Vida', extra: ['pop'] },
  { genre: 'rock', artist: 'Red Hot Chili Peppers', title: 'Californication' },
  { genre: 'rock', artist: 'Green Day', title: 'Boulevard of Broken Dreams' },
  { genre: 'hiphop', artist: 'Eminem', title: 'Without Me' },
  { genre: 'hiphop', artist: 'Kanye West', title: 'Stronger', extra: ['edm'] },
  { genre: 'hiphop', artist: 'OutKast', title: 'Hey Ya!', extra: ['pop'] },
  { genre: 'hiphop', artist: 'Dr. Dre', title: 'Still D.R.E.' },
  { genre: 'hiphop', artist: '50 Cent', title: 'In da Club' },
  { genre: 'hiphop', artist: 'The Notorious B.I.G.', title: 'Juicy' },
  { genre: 'edm', artist: 'Avicii', title: 'Wake Me Up', extra: ['pop'] },
  { genre: 'edm', artist: 'Daft Punk', title: 'Around the World' },
  { genre: 'edm', artist: 'Calvin Harris', title: 'Summer', extra: ['pop'] },
  { genre: 'edm', artist: 'Swedish House Mafia', title: "Don't You Worry Child" },
  { genre: 'edm', artist: 'The Chainsmokers', title: 'Closer', extra: ['pop'] },
  { genre: 'edm', artist: 'Major Lazer', title: 'Lean On', extra: ['pop'] },
  { genre: 'edm', artist: 'Skrillex', title: 'Bangarang' },
  { genre: 'edm', artist: 'Martin Garrix', title: 'Animals' },
  { genre: 'edm', artist: 'Alan Walker', title: 'Faded' },
  { genre: 'edm', artist: 'Cascada', title: 'Everytime We Touch', extra: ['pop'] },
]

async function fetchStatsFmArtistTopTracks(artistId, count, minPopularity = 58) {
  const data = await fetchJson(`https://api.stats.fm/api/v1/artists/${artistId}/tracks?limit=100`)
  const items = (data?.items || [])
    .filter(
      (t) =>
        t?.name &&
        t?.externalIds?.appleMusic?.[0] &&
        (t.spotifyPopularity || 0) >= minPopularity &&
        !isSpam(t.name, t.artists?.[0]?.name || ''),
    )
    .sort((a, b) => (b.spotifyPopularity || 0) - (a.spotifyPopularity || 0))

  const seenTitle = new Set()
  const out = []
  for (const t of items) {
    const k = cleanTitle(t.name)
    if (!k || seenTitle.has(k)) continue
    seenTitle.add(k)
    const id = Number(t.externalIds.appleMusic[0])
    if (Number.isFinite(id) && id > 0) {
      out.push({ id, pop: t.spotifyPopularity || 0 })
      if (out.length >= count) break
    }
  }
  return out
}

async function resolveClassicTrack(entry) {
  // Try stats.fm elastic title search first (no iTunes search rate limit)
  const sf = await fetchJson(
    `https://api.stats.fm/api/v1/search/elastic?query=${encodeURIComponent(entry.title)}&type=track&limit=10`,
  )
  const wantA = norm(entry.artist)
  const sfHit = (sf?.items?.tracks || []).find(
    (t) =>
      t?.externalIds?.appleMusic?.[0] &&
      !isSpam(t.name, t.artists?.[0]?.name || '') &&
      (t.artists || []).some((a) => norm(a.name).includes(wantA) || wantA.includes(norm(a.name))),
  )
  if (sfHit) return Number(sfHit.externalIds.appleMusic[0])

  // Fallback to a single polite iTunes search
  const url =
    'https://itunes.apple.com/search?' +
    new URLSearchParams({ term: `${entry.title} ${entry.artist}`, entity: 'song', media: 'music', limit: '6' })
  const it = await fetchJson(url, 2)
  const wantT = cleanTitle(entry.title)
  const itHit = (it?.results || []).find(
    (r) =>
      r.trackId &&
      r.previewUrl &&
      !isSpam(r.trackName, r.artistName) &&
      (norm(r.artistName).includes(wantA) || wantA.includes(norm(r.artistName).split(' ')[0])) &&
      (cleanTitle(r.trackName) === wantT || cleanTitle(r.trackName).includes(wantT)),
  )
  return itHit ? itHit.trackId : null
}

async function main() {
  // Map of Apple Music trackId -> { forcedMask, genreHints[] }
  const idMeta = new Map()
  const addId = (id, forcedMask = 0, genreHints = []) => {
    const num = Number(id)
    if (!Number.isFinite(num) || num <= 0) return
    const prev = idMeta.get(num)
    if (prev) {
      prev.forcedMask |= forcedMask
      prev.genreHints.push(...genreHints)
    } else {
      idMeta.set(num, { forcedMask, genreHints: [...genreHints] })
    }
  }

  // 1) Original 39 starter hits
  for (const item of ORIGINAL_GLOBAL_IDS) {
    addId(item.id, item.mask)
  }

  // 2) stats.fm Global Top Tracks charts (lifetime + months, high popularity)
  console.error('1) Fetching stats.fm Global Top Tracks (lifetime + months)...')
  const [lifeChart, monthChart, topArtistsChart] = await Promise.all([
    fetchJson('https://api.stats.fm/api/v1/charts/top/tracks?range=lifetime&limit=250'),
    fetchJson('https://api.stats.fm/api/v1/charts/top/tracks?range=months&limit=250'),
    fetchJson('https://api.stats.fm/api/v1/charts/top/artists?range=lifetime&limit=80'),
  ])

  for (const chart of [lifeChart, monthChart]) {
    for (const item of chart?.items || []) {
      const tr = item.track
      if (!tr?.name || isSpam(tr.name, tr.artists?.[0]?.name || '')) continue
      const amId = tr.externalIds?.appleMusic?.[0]
      if (amId) addId(amId, 0)
    }
  }
  console.error(`   -> ${idMeta.size} unique Apple Music IDs from global charts`)

  // 2b) Resolve must-have multi-decade classics
  console.error(`1b) Resolving ${MUST_HAVE_CLASSICS.length} must-have classics...`)
  for (const entry of MUST_HAVE_CLASSICS) {
    const id = await resolveClassicTrack(entry)
    if (id) {
      let mask = GENRE_BITS[entry.genre] || 0
      for (const ex of entry.extra || []) mask |= GENRE_BITS[ex] || 0
      addId(id, mask)
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  console.error(`   -> ${idMeta.size} unique Apple Music IDs after must-have classics`)

  // 3) Top 60 stats.fm global lifetime artists (top 4 high-popularity tracks each)
  const topArtists = (topArtistsChart?.items || []).slice(0, 60)
  console.error(`2) Fetching popular tracks for ${topArtists.length} stats.fm global lifetime artists...`)
  for (let i = 0; i < topArtists.length; i += 6) {
    const batch = topArtists.slice(i, i + 6)
    await Promise.all(
      batch.map(async (item) => {
        const artist = item.artist
        if (!artist?.id) return
        const tracks = await fetchStatsFmArtistTopTracks(artist.id, 4, 62)
        for (const t of tracks) {
          addId(t.id, 0, artist.genres || [])
        }
      }),
    )
    await new Promise((r) => setTimeout(r, 120))
  }
  console.error(`   -> ${idMeta.size} unique Apple Music IDs after global top artists`)

  // 4) Curated multi-decade iconic artists across Pop, Rock, Hip Hop, EDM (min popularity 56)
  console.error(`3) Fetching popular tracks for ${ICONIC_GENRE_ARTISTS.length} multi-decade Pop/Rock/HipHop/EDM artists...`)
  for (let i = 0; i < ICONIC_GENRE_ARTISTS.length; i += 6) {
    const batch = ICONIC_GENRE_ARTISTS.slice(i, i + 6)
    await Promise.all(
      batch.map(async (entry) => {
        const res = await fetchJson(
          `https://api.stats.fm/api/v1/search/elastic?query=${encodeURIComponent(entry.name)}&type=artist&limit=3`,
        )
        const artists = res?.items?.artists || []
        const exact =
          artists.find((a) => norm(a.name) === norm(entry.name)) ||
          artists.sort((a, b) => (b.followers || 0) - (a.followers || 0))[0]
        if (!exact?.id) return
        const minPop = entry.genre === 'edm' ? 50 : 58
        const tracks = await fetchStatsFmArtistTopTracks(exact.id, entry.count, minPop)
        const forcedMask = GENRE_BITS[entry.genre] || 0
        for (const t of tracks) {
          addId(t.id, forcedMask, exact.genres || [])
        }
      }),
    )
    await new Promise((r) => setTimeout(r, 140))
  }
  console.error(`   -> ${idMeta.size} unique Apple Music IDs before iTunes lookup verification`)

  // 5) Batched iTunes Lookup verification (80 IDs per request -> guarantees live previewUrl)
  const allIds = [...idMeta.keys()]
  const catalog = []
  const seenKey = new Set()
  const perArtistCount = new Map()

  console.error(`4) Verifying ${allIds.length} IDs via batched iTunes Lookup...`)
  for (let i = 0; i < allIds.length; i += 80) {
    const chunk = allIds.slice(i, i + 80)
    const data = await fetchJson(`https://itunes.apple.com/lookup?id=${chunk.join(',')}`, 4)
    for (const raw of data?.results || []) {
      if (!raw.trackId || !raw.trackName || !raw.artistName || !raw.previewUrl) continue
      if (isSpam(raw.trackName, raw.artistName)) continue

      const key = `${cleanTitle(raw.trackName)}|${norm(raw.artistName)}`
      if (seenKey.has(key)) continue

      // Cap any single artist at 7 songs so Global stays diverse and varied
      const artistKey = norm(raw.artistName.split(/[&,]|feat\.|ft\./i)[0])
      const prevCount = perArtistCount.get(artistKey) || 0
      const isOrig = ORIGINAL_GLOBAL_IDS.some((o) => o.id === raw.trackId)
      if (!isOrig && prevCount >= 7) continue

      const meta = idMeta.get(raw.trackId) || { forcedMask: 0, genreHints: [] }
      const mask = meta.forcedMask | classifyGenreMask(raw.primaryGenreName || '', meta.genreHints)
      const parsedYear = raw.releaseDate ? Number(raw.releaseDate.slice(0, 4)) : undefined

      seenKey.add(key)
      perArtistCount.set(artistKey, prevCount + 1)
      catalog.push({
        id: raw.trackId,
        title: raw.trackName,
        artist: raw.artistName,
        album: raw.collectionName || '',
        artworkUrl: (raw.artworkUrl100 || '').replace('100x100bb', '300x300bb'),
        previewUrl: raw.previewUrl,
        primaryGenre: raw.primaryGenreName || 'Pop',
        releaseYear: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
        genreMask: mask,
        trackViewUrl: raw.trackViewUrl,
      })
    }
    await new Promise((r) => setTimeout(r, 220))
  }

  // Sort deterministically by track ID
  catalog.sort((a, b) => a.id - b.id)

  const counts = {
    total: catalog.length,
    pop: catalog.filter((t) => (t.genreMask & GENRE_BITS.pop) !== 0).length,
    rock: catalog.filter((t) => (t.genreMask & GENRE_BITS.rock) !== 0).length,
    hiphop: catalog.filter((t) => (t.genreMask & GENRE_BITS.hiphop) !== 0).length,
    edm: catalog.filter((t) => (t.genreMask & GENRE_BITS.edm) !== 0).length,
  }

  const outPath = path.resolve(process.cwd(), 'src/data/globalCatalog.json')
  fs.writeFileSync(outPath, JSON.stringify(catalog, null, 2) + '\n')
  console.log('Wrote src/data/globalCatalog.json:', counts)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
