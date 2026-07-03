import { memo, useEffect, useRef, useState } from 'react'

type HeroVideoProps = {
  videoUrl: string
  posterUrl: string
}

function HeroVideoComponent({ videoUrl, posterUrl }: HeroVideoProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [shouldLoad, setShouldLoad] = useState(false)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    const host = hostRef.current
    if (!host) {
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

  return (
    <div className="hero-media" ref={hostRef} aria-hidden="true">
      <video
        className={`hero-video ${isReady ? 'loaded' : ''}`}
        autoPlay
        muted
        loop
        playsInline
        preload="none"
        poster={posterUrl}
        onLoadedData={() => setIsReady(true)}
      >
        {shouldLoad ? <source src={videoUrl} type="video/mp4" /> : null}
      </video>
    </div>
  )
}

export const HeroVideo = memo(HeroVideoComponent)