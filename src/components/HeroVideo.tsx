import { memo, useEffect, useRef, useState } from 'react'

type HeroVideoProps = {
  videoUrl: string
  posterUrl?: string
  /** Shows a pause/play button (autoplaying video longer than 5 s should be pausable). */
  showToggle?: boolean
}

function HeroVideoComponent({ videoUrl, posterUrl, showToggle = false }: HeroVideoProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  // Without IntersectionObserver (old browsers, tests) load straight away.
  const [shouldLoad, setShouldLoad] = useState(() => typeof IntersectionObserver === 'undefined')
  const [isReady, setIsReady] = useState(false)
  const [isPaused, setIsPaused] = useState(false)

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
      return
    }

    if (typeof IntersectionObserver === 'undefined') {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries
        if (!entry?.isIntersecting) {
          return
        }

        setShouldLoad(true)
        observer.disconnect()
      },
      { rootMargin: '220px' },
    )

    observer.observe(host)

    return () => {
      observer.disconnect()
    }
  }, [])

  const togglePlayback = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      void video.play().catch(() => undefined)
      setIsPaused(false)
    } else {
      video.pause()
      setIsPaused(true)
    }
  }

  return (
    <div className="hero-media" ref={hostRef}>
      <video
        ref={videoRef}
        className={`hero-video ${isReady ? 'loaded' : ''}`}
        autoPlay
        muted
        loop
        playsInline
        preload="none"
        poster={posterUrl || undefined}
        aria-hidden="true"
        onLoadedData={() => setIsReady(true)}
        onCanPlay={(event) => {
          // The source is attached lazily, which can skip `autoplay`; start it explicitly.
          if (!isPaused && event.currentTarget.paused) {
            void event.currentTarget.play().catch(() => undefined)
          }
        }}
      >
        {shouldLoad ? <source src={videoUrl} type="video/mp4" /> : null}
      </video>
      {showToggle ? (
        <button
          type="button"
          className="hero-video-toggle"
          onClick={togglePlayback}
          aria-label={isPaused ? 'Play background video' : 'Pause background video'}
        >
          {isPaused ? (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
          )}
        </button>
      ) : null}
    </div>
  )
}

export const HeroVideo = memo(HeroVideoComponent)
