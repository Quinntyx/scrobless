import { useCallback, useEffect, useRef, useState } from 'react'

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
 * Plays an audio preview from t = 0 up to `limitSeconds`, stopping with
 * requestAnimationFrame precision so even 0.1s and 0.5s snippets cut cleanly.
 * Calling `setLimit(nextSeconds)` while playing extends the stop boundary seamlessly
 * from the current playhead position without pausing or restarting.
 */
export function useAudioSnippet(previewUrl: string | undefined): AudioSnippetControls {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const limitRef = useRef<number>(0.1)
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
        audio.currentTime = 0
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

    if (!previewUrl) {
      audioRef.current = null
      return
    }

    const audio = new Audio(previewUrl)
    audio.preload = 'auto'
    audioRef.current = audio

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

      try {
        audio.currentTime = 0
      } catch {
        // Ignore
      }

      setIsLoading(true)
      const playPromise = audio.play()

      const tick = () => {
        const a = audioRef.current
        if (!a || a.paused) {
          setIsPlaying(false)
          return
        }

        const now = performance.now()
        if (startWallRef.current === null && a.currentTime > 0) {
          startWallRef.current = now - a.currentTime * 1000
        }
        const elapsed =
          startWallRef.current !== null
            ? Math.max(a.currentTime, (now - startWallRef.current) / 1000)
            : a.currentTime

        if (elapsed >= limitRef.current) {
          a.pause()
          try {
            a.currentTime = 0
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
            startWallRef.current = performance.now()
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
        startWallRef.current = performance.now()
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
