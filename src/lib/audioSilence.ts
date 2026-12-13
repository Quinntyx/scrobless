/**
 * Detects dead leading silence in an audio preview so the 0.1s / 0.5s snippets
 * always start where audible sound actually begins — using a very low threshold
 * (~ -52 dBFS) so real fade-ins are preserved intact.
 */

export const SILENCE_PEAK_THRESHOLD = 0.0025 // ~ -52 dBFS (just above digital noise floor)
export const SILENCE_WINDOW_SECONDS = 0.01 // 10ms scan windows
export const MIN_TRIM_OFFSET_SECONDS = 0.04 // ignore sub-40ms leading padding
export const ATTACK_CUSHION_SECONDS = 0.02 // keep 20ms lead-in so attacks aren't clipped
export const MAX_SILENCE_SCAN_SECONDS = 12 // never skip more than 12s into a 30s preview

/**
 * Pure PCM leading-silence detector. Scans all channels in 10ms windows and returns
 * the start offset (in seconds) where signal first exceeds `threshold`, minus a small
 * lead-in cushion so transients and gentle fade-ins stay intact.
 */
export function findLeadingSilenceOffset(
  channels: readonly Float32Array[],
  sampleRate: number,
  options?: {
    threshold?: number
    maxScanSeconds?: number
    minTrimSeconds?: number
    cushionSeconds?: number
  },
): number {
  if (channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return 0
  }

  const totalSamples = channels[0]?.length ?? 0
  if (totalSamples === 0) return 0

  const threshold = options?.threshold ?? SILENCE_PEAK_THRESHOLD
  const maxScanSeconds = options?.maxScanSeconds ?? MAX_SILENCE_SCAN_SECONDS
  const minTrimSeconds = options?.minTrimSeconds ?? MIN_TRIM_OFFSET_SECONDS
  const cushionSeconds = options?.cushionSeconds ?? ATTACK_CUSHION_SECONDS

  const totalDuration = totalSamples / sampleRate
  // Always leave at least 15s of remaining preview audio if the clip is long enough
  const safeMaxSeconds = Math.min(maxScanSeconds, Math.max(0, totalDuration - 15))
  const maxScanSamples = Math.min(totalSamples, Math.floor(safeMaxSeconds * sampleRate))
  if (maxScanSamples <= 0) return 0

  const windowSamples = Math.max(1, Math.round(SILENCE_WINDOW_SECONDS * sampleRate))

  for (let start = 0; start < maxScanSamples; start += windowSamples) {
    const end = Math.min(start + windowSamples, maxScanSamples)
    let peak = 0
    for (let c = 0; c < channels.length; c++) {
      const ch = channels[c]
      const chEnd = Math.min(end, ch.length)
      for (let i = start; i < chEnd; i++) {
        const amp = Math.abs(ch[i])
        if (amp > peak) peak = amp
      }
      if (peak >= threshold) break
    }

    if (peak >= threshold) {
      const firstAudibleSec = start / sampleRate
      if (firstAudibleSec < minTrimSeconds) return 0
      return Math.max(0, Number((firstAudibleSec - cushionSeconds).toFixed(3)))
    }
  }

  // If the entire scan range was below threshold, leave start at 0 rather than jumping blindly
  return 0
}

const silenceOffsetCache = new Map<string, number>()
const inflightDetections = new Map<string, Promise<number>>()

function createDecoderContext(): BaseAudioContext | null {
  if (typeof window === 'undefined') return null
  const OfflineCtor =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext
  if (OfflineCtor) {
    try {
      return new OfflineCtor(1, 1, 44100)
    } catch {
      // Fall through to AudioContext
    }
  }
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (AudioCtor) {
    try {
      return new AudioCtor()
    } catch {
      return null
    }
  }
  return null
}

/**
 * Fetches and decodes a CORS-enabled audio preview in the background to compute its
 * leading silence offset. Cached per URL for the session and gracefully returns 0 on
 * any network, CORS, or decode error.
 */
export function detectLeadingSilenceOffset(previewUrl: string): Promise<number> {
  const cached = silenceOffsetCache.get(previewUrl)
  if (cached !== undefined) return Promise.resolve(cached)

  const existing = inflightDetections.get(previewUrl)
  if (existing) return existing

  const promise = (async (): Promise<number> => {
    const ctx = createDecoderContext()
    if (!ctx) return 0

    try {
      const res = await fetch(previewUrl, { mode: 'cors' })
      if (!res.ok) return 0
      const arrayBuffer = await res.arrayBuffer()
      const decoded = await ctx.decodeAudioData(arrayBuffer)
      const channels: Float32Array[] = []
      for (let c = 0; c < decoded.numberOfChannels; c++) {
        channels.push(decoded.getChannelData(c))
      }
      const offset = findLeadingSilenceOffset(channels, decoded.sampleRate)
      silenceOffsetCache.set(previewUrl, offset)
      return offset
    } catch {
      return 0
    } finally {
      inflightDetections.delete(previewUrl)
      if ('close' in ctx && typeof (ctx as AudioContext).close === 'function') {
        void (ctx as AudioContext).close().catch(() => {})
      }
    }
  })()

  inflightDetections.set(previewUrl, promise)
  return promise
}

export function getCachedSilenceOffset(previewUrl: string): number | undefined {
  return silenceOffsetCache.get(previewUrl)
}
