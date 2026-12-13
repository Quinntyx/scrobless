import { useCallback, useEffect, useRef, useState } from 'react'
import { detectLeadingSilenceOffset, getCachedSilenceOffset } from '../lib/audioSilence'

export interface AudioSnippetControls {
  isPlaying: boolean
  isLoading: boolean
  currentTime: number
  error: string | null
  play: (limitSeconds: number) => void
  stop: () => void
  toggle: (limitSeconds: number) => void
  /** Dynamically updates the stopping boundary while playing without interrupting playback */
  setLimit: (limitSeconds: number) => void
}

/**
 * Plays an audio preview from its first audible moment (skipping dead leading silence
 * while preserving genuine fade-ins) up to `limitSeconds`, stopping with
 * requestAnimationFrame precision so even 0.1s and 0.5s snippets cut cleanly.
 * Calling `setLimit(nextSeconds)` while playing extends the stop boundary seamlessly
 * from the current playhead position without pausing or restarting.
 */
export function useAudioSnippet(previewUrl: string | undefined): AudioSnippetControls {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const limitRef = useRef<number>(0.1)
  const startOffsetRef = useRef<number>(0)
  const startWallRef = useRef<number | null>(null)

  const [isPlaying, setIsPlaying] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const cancelRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const stop = useCallback(() => {
    cancelRaf()
    startWallRef.current = null
    const audio = audioRef.current
    if (audio) {
      audio.pause()
      try {
        audio.currentTime = startOffsetRef.current
      } catch {
        // Ignore if not seekable yet
      }
    }
    setIsPlaying(false)
    setIsLoading(false)
    setCurrentTime(0)
  }, [cancelRaf])

  const setLimit = useCallback((limitSeconds: number) => {
    limitRef.current = limitSeconds
  }, [])

  useEffect(() => {
    stop()
    setError(null)
    startOffsetRef.current = previewUrl ? (getCachedSilenceOffset(previewUrl) ?? 0) : 0

    if (!previewUrl) {
      audioRef.current = null
      return
    }

    let cancelled = false
    const audio = new Audio(previewUrl)
    audio.preload = 'auto'
    audioRef.current = audio

    // Pre-analyze leading silence in the background so Play starts at the first audible moment
    void detectLeadingSilenceOffset(previewUrl).then((offset) => {
      if (cancelled || audioRef.current !== audio) return
      startOffsetRef.current = offset
      if (offset <= 0) return
      try {
        if (audio.paused && audio.currentTime < offset) {
          audio.currentTime = offset
        } else if (!audio.paused && audio.currentTime < offset) {
          // User clicked Play before silence analysis completed; jump straight past the dead silence
          audio.currentTime = offset
          startWallRef.current = null
        }
      } catch {
        // Ignore if metadata isn't seekable yet; play() will apply startOffsetRef on start
      }
    })

    const handleEnded = () => {
      cancelRaf()
      startWallRef.current = null
      setIsPlaying(false)
      setCurrentTime(0)
    }

    const handleError = () => {
      cancelRaf()
      startWallRef.current = null
      setIsPlaying(false)
      setIsLoading(false)
      setError('Audio preview unavailable for this track.')
    }

    audio.addEventListener('ended', handleEnded)
    audio.addEventListener('error', handleError)

    return () => {
      cancelled = true
      cancelRaf()
      audio.pause()
      audio.removeEventListener('ended', handleEnded)
      audio.removeEventListener('error', handleError)
      audio.src = ''
      audioRef.current = null
    }
  }, [previewUrl, stop, cancelRaf])

  const play = useCallback(
    (limitSeconds: number) => {
      const audio = audioRef.current
      if (!audio || !previewUrl) {
        setError('No audio preview loaded.')
        return
      }

      cancelRaf()
      setError(null)
      limitRef.current = limitSeconds
      startWallRef.current = null

      const initialOffset = startOffsetRef.current
      try {
        audio.currentTime = initialOffset
      } catch {
        // Ignore if not seekable yet; re-applied on play resolution
      }

      setIsLoading(true)
      const playPromise = audio.play()

      const tick = () => {
        const a = audioRef.current
        if (!a || a.paused) {
          setIsPlaying(false)
          return
        }

        const offset = startOffsetRef.current
        const audioElapsed = Math.max(0, a.currentTime - offset)
        const now = performance.now()
        // Anchor wall-clock interpolation only after playback genuinely advances past the
        // start offset so seek/buffer priming never eats into a 0.1s snippet.
        if (startWallRef.current === null && audioElapsed > 0.005) {
          startWallRef.current = now - audioElapsed * 1000
        }
        const elapsed =
          startWallRef.current !== null
            ? Math.max(audioElapsed, (now - startWallRef.current) / 1000)
            : audioElapsed

        if (elapsed >= limitRef.current) {
          a.pause()
          try {
            a.currentTime = offset
          } catch {
            // Ignore
          }
          startWallRef.current = null
          setIsPlaying(false)
          setCurrentTime(0)
          rafRef.current = null
          return
        }

        setCurrentTime(Math.min(elapsed, limitRef.current))
        rafRef.current = requestAnimationFrame(tick)
      }

      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            const a = audioRef.current
            if (a && startOffsetRef.current > 0 && a.currentTime < startOffsetRef.current - 0.05) {
              try {
                a.currentTime = startOffsetRef.current
              } catch {
                // Ignore
              }
            }
            setIsLoading(false)
            setIsPlaying(true)
            setCurrentTime(0)
            rafRef.current = requestAnimationFrame(tick)
          })
          .catch(() => {
            setIsLoading(false)
            setIsPlaying(false)
            setError('Click play again to allow audio playback.')
          })
      } else {
        setIsLoading(false)
        setIsPlaying(true)
        rafRef.current = requestAnimationFrame(tick)
      }
    },
    [previewUrl, cancelRaf],
  )

  const toggle = useCallback(
    (limitSeconds: number) => {
      if (isPlaying) {
        stop()
      } else {
        play(limitSeconds)
      }
    },
    [isPlaying, play, stop],
  )

  return {
    isPlaying,
    isLoading,
    currentTime,
    error,
    play,
    stop,
    toggle,
    setLimit,
  }
}
