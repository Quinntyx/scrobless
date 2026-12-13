import type { CategoryTab, ChallengePayload, GenreKey } from '../types'

export const DEFAULT_CATEGORY_LABELS: readonly string[] = ['Pop', 'Rock', 'Hip Hop', 'EDM']

export const GENRE_TABS: ReadonlyArray<CategoryTab> = [
  { key: 'top', label: 'Top Hits', bit: 0 },
  { key: 'pop', label: 'Pop', bit: 1 },
  { key: 'rock', label: 'Rock', bit: 2 },
  { key: 'hiphop', label: 'Hip Hop', bit: 4 },
  { key: 'edm', label: 'EDM', bit: 8 },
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

export function categoryLabelToKey(label: string): string {
  const norm = label.toLowerCase().trim()
  if (norm === 'hip hop' || norm === 'hip-hop') return 'hiphop'
  return norm.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cat'
}

/**
 * Returns the ordered tab list (`Top Hits` + up to 4 dynamic categories) for a challenge.
 */
export function getChallengeTabs(payload: Pick<ChallengePayload, 'categories'>): CategoryTab[] {
  const labels =
    payload.categories !== undefined ? payload.categories : Array.from(DEFAULT_CATEGORY_LABELS)

  const tabs: CategoryTab[] = [{ key: 'top', label: 'Top Hits', bit: 0 }]
  labels.slice(0, 4).forEach((label, idx) => {
    tabs.push({
      key: categoryLabelToKey(label),
      label,
      bit: 1 << idx,
    })
  })
  return tabs
}

export function matchesGenre(
  genreMask: number,
  genre: GenreKey,
  tabs: readonly CategoryTab[] = GENRE_TABS,
): boolean {
  if (genre === 'top') return true
  const tab = tabs.find((t) => t.key === genre)
  if (!tab) return false
  if (tab.bit === 0) return true
  return (genreMask & tab.bit) !== 0
}

export function genreMaskToLabels(
  genreMask: number,
  tabs: readonly CategoryTab[] = GENRE_TABS,
): string[] {
  const labels: string[] = []
  for (const tab of tabs) {
    if (tab.bit !== 0 && (genreMask & tab.bit) !== 0) {
      labels.push(tab.label)
    }
  }
  return labels
}

const IGNORED_TAGS = new Set([
  'seen live',
  'favorites',
  'favourite',
  'favorite',
  'my music',
  'all',
  'music',
  'english',
  'american',
  'british',
  'male vocalists',
  'female vocalists',
  'under 2000 listeners',
  'spotify',
  'awesome',
  'love',
  'chill',
  'albums i own',
  '00s',
  '10s',
  '20s',
  '90s',
  '80s',
  '70s',
  '60s',
])

const CANONICAL_RULES: ReadonlyArray<[RegExp, string]> = [
  [/\b(rap metal|nu metal|metalcore|death metal|black metal|thrash|heavy metal|djent|doom metal|metal)\b/i, 'Metal'],
  [/\b(rap rock|garage rock|indie rock|math rock|noise rock|post[- ]?rock|shoegaze|britpop)\b/i, 'Indie Rock'],
  [/\b(pop punk|post[- ]?punk|punk|emo|hardcore|screamo|grunge)\b/i, 'Punk / Emo'],
  [/\b(hip[- ]?hop|rap|trap|drill|grime|boom bap|cloud rap)\b/i, 'Hip Hop'],
  [/\b(r&b|rnb|neo[- ]?soul|soul|motown)\b/i, 'R&B'],
  [/\b(k[- ]?pop|korean pop)\b/i, 'K-Pop'],
  [/\b(j[- ]?pop|japanese pop|city pop)\b/i, 'J-Pop'],
  [/\b(synth[- ]?pop|electropop|hyperpop|dance pop|dream pop)\b/i, 'Synthpop'],
  [/\b(indie pop|bedroom pop|art pop|chamber pop)\b/i, 'Indie Pop'],
  [/\b(indie)\b/i, 'Indie'],
  [/\b(alternative|alt[- ]?rock)\b/i, 'Alternative'],
  [/\b(classic rock|hard rock|psychedelic rock|prog rock|progressive rock|rock)\b/i, 'Rock'],
  [/\b(house|deep house|tech house|progressive house|tropical house|slap house|acid house)\b/i, 'House'],
  [/\b(techno|trance|hardstyle|psytrance|acid techno|melodic techno)\b/i, 'Techno'],
  [/\b(drum and bass|drum & bass|dnb|jungle|dubstep|uk garage|breakbeat|riddim|brostep|drumstep|neurofunk)\b/i, 'Bass / DnB'],
  [/\b(edm|electronic|electronica|dance|electro|synthwave|idm|club|future bass|melodic bass|color bass|midtempo)\b/i, 'Electronic'],
  [/\b(country|americana|bluegrass)\b/i, 'Country'],
  [/\b(folk|acoustic|singer[/-]songwriter)\b/i, 'Folk'],
  [/\b(jazz|bossa nova|swing|bebop)\b/i, 'Jazz'],
  [/\b(funk|disco)\b/i, 'Funk / Disco'],
  [/\b(latin|reggaeton|salsa|bachata|urbano latino)\b/i, 'Latin'],
  [/\b(classical|orchestral|piano|baroque)\b/i, 'Classical'],
  [/\b(soundtrack|anime|video game|ost|score)\b/i, 'Soundtrack'],
  [/\b(ambient|downtempo|lo[- ]?fi|trip[- ]?hop|chillwave)\b/i, 'Ambient'],
  [/\b(reggae|dub|ska)\b/i, 'Reggae'],
  [/\b(blues)\b/i, 'Blues'],
  [/\b(pop)\b/i, 'Pop'],
]

export function canonicalizeTag(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase()
  if (!cleaned || cleaned.length < 2 || IGNORED_TAGS.has(cleaned)) return null

  for (const [pattern, label] of CANONICAL_RULES) {
    if (pattern.test(cleaned)) return label
  }
  return null
}

function yearToDecadeLabel(year?: number): string | null {
  if (!year || !Number.isFinite(year) || year < 1950 || year > 2039) return null
  const dec = Math.floor(year / 10) * 10
  if (dec < 2000) return `${String(dec).slice(2)}s` // 70s, 80s, 90s
  return `${dec}s` // 2000s, 2010s, 2020s
}

export interface TagClassificationInput {
  primaryGenre: string
  tags: string[]
  releaseYear?: number
}

/**
 * Deterministically selects up to 4 dynamic category tabs based on the statistical
 * distribution of tags/genres across the pool, returning both the locked category
 * labels and the per-track category bitmask array.
 *
 * - Prefers distinct, well-balanced genres (avoiding near-duplicate overlapping tags
 *   and skipping empty categories).
 * - For homogeneous pools (e.g. a single artist whose catalog is mostly one genre),
 *   supplements with decade buckets (`2000s`, `2010s`, `2020s`) when they cleanly
 *   partition the pool.
 */
export function selectDynamicCategories(
  items: readonly TagClassificationInput[],
  maxCategories = 4,
): { categories: string[]; masks: number[] } {
  const n = items.length
  if (n === 0) {
    return { categories: [], masks: [] }
  }

  // Build per-item tag sets (genre tags + optional decade tag)
  const itemGenreTags: Array<Set<string>> = []
  const itemDecadeTag: Array<string | null> = []

  const genreSets = new Map<string, Set<number>>()
  const decadeSets = new Map<string, Set<number>>()

  for (let i = 0; i < n; i++) {
    const it = items[i]
    const tags = new Set<string>()
    const rawList = [it.primaryGenre, ...it.tags]
    for (const raw of rawList) {
      const canon = canonicalizeTag(raw)
      if (canon) tags.add(canon)
    }
    itemGenreTags.push(tags)
    for (const t of tags) {
      let s = genreSets.get(t)
      if (!s) {
        s = new Set<number>()
        genreSets.set(t, s)
      }
      s.add(i)
    }

    const dec = yearToDecadeLabel(it.releaseYear)
    itemDecadeTag.push(dec)
    if (dec) {
      let ds = decadeSets.get(dec)
      if (!ds) {
        ds = new Set<number>()
        decadeSets.set(dec, ds)
      }
      ds.add(i)
    }
  }

  const minCount = n >= 12 ? Math.max(2, Math.ceil(n * 0.08)) : Math.min(2, n)

  const scoreCandidate = (count: number): number => {
    const ratio = count / n
    // Favor informative splits (peak around 25%–55% coverage), penalize near-100% umbrella tags
    const balance = 1 - Math.abs(ratio - 0.38)
    const umbrellaPenalty = ratio > 0.9 ? 0.55 : 0
    return count * Math.max(0.15, balance - umbrellaPenalty)
  }

  const jaccard = (a: Set<number>, b: Set<number>): number => {
    let inter = 0
    for (const x of a) {
      if (b.has(x)) inter++
    }
    const union = a.size + b.size - inter
    return union === 0 ? 0 : inter / union
  }

  const selected: Array<{ label: string; members: Set<number>; isDecade: boolean }> = []

  const pickFromMap = (poolMap: Map<string, Set<number>>, isDecade: boolean, maxAdd: number) => {
    const candidates = Array.from(poolMap.entries())
      .filter(([, members]) => members.size >= minCount && members.size < n)
      .sort((a, b) => {
        const diff = scoreCandidate(b[1].size) - scoreCandidate(a[1].size)
        if (Math.abs(diff) > 1e-6) return diff
        if (b[1].size !== a[1].size) return b[1].size - a[1].size
        return a[0].localeCompare(b[0])
      })

    let added = 0
    for (const [label, members] of candidates) {
      if (selected.length >= maxCategories || added >= maxAdd) break
      const tooSimilar = selected.some((s) => jaccard(s.members, members) >= 0.72)
      if (tooSimilar) continue
      selected.push({ label, members, isDecade })
      added++
    }
  }

  // 1) Primary pass: pick distinct genres from the pool's tag distribution
  pickFromMap(genreSets, false, maxCategories)

  // 2) If fewer than 2 genres split the pool (e.g. single-artist / single-genre group),
  //    supplement with chronological decades that genuinely partition the songs
  if (selected.length < 3 && decadeSets.size >= 2) {
    pickFromMap(decadeSets, true, maxCategories - selected.length)
  }

  // Sort final tabs deterministically: genres by count DESC (then label ASC), decades chronologically
  const genresOut = selected
    .filter((s) => !s.isDecade)
    .sort((a, b) => b.members.size - a.members.size || a.label.localeCompare(b.label))
  const decadesOut = selected
    .filter((s) => s.isDecade)
    .sort((a, b) => {
      const yr = (lbl: string) => (lbl.length === 3 ? 1900 + Number(lbl.slice(0, 2)) : Number(lbl.slice(0, 4)))
      return yr(a.label) - yr(b.label)
    })

  const finalList = [...genresOut, ...decadesOut].slice(0, maxCategories)
  const categories = finalList.map((f) => f.label)

  const masks = new Array<number>(n).fill(0)
  for (let bitIdx = 0; bitIdx < finalList.length; bitIdx++) {
    const bit = 1 << bitIdx
    for (const trackIdx of finalList[bitIdx].members) {
      masks[trackIdx] |= bit
    }
  }

  return { categories, masks }
}

/**
 * Legacy 4-genre classifier kept for unit tests and single-track fallback resolution.
 */
export function classifyGenreMask(primaryGenre: string, tags: string[] = []): number {
  const combined = [primaryGenre, ...tags].map((s) => s.toLowerCase().trim()).filter(Boolean)
  let mask = 0

  for (const token of combined) {
    const canon = canonicalizeTag(token)
    if (
      canon === 'Pop' ||
      canon === 'Synthpop' ||
      canon === 'Indie Pop' ||
      canon === 'K-Pop' ||
      canon === 'J-Pop' ||
      canon === 'R&B' ||
      canon === 'Funk / Disco'
    ) {
      mask |= GENRE_BITS.pop
    }
    if (
      canon === 'Rock' ||
      canon === 'Alternative' ||
      canon === 'Indie Rock' ||
      canon === 'Indie' ||
      canon === 'Metal' ||
      canon === 'Punk / Emo' ||
      canon === 'Folk' ||
      canon === 'Country'
    ) {
      mask |= GENRE_BITS.rock
    }
    if (canon === 'Hip Hop') {
      mask |= GENRE_BITS.hiphop
    }
    if (canon === 'Electronic' || canon === 'House' || canon === 'Techno' || canon === 'Bass / DnB' || canon === 'Ambient') {
      mask |= GENRE_BITS.edm
    }
  }

  if (mask === 0) mask |= GENRE_BITS.pop
  return mask
}
