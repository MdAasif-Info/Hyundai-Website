import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { memo, useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import type { HeroSlide } from '../../shared/hero'

const AUTOPLAY_MS = 7000
const SWIPE_THRESHOLD_PX = 50

type HeroCarouselProps = Readonly<{ slides: HeroSlide[] }>

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function SlideCta({ slide }: Readonly<{ slide: HeroSlide }>) {
  if (!slide.ctaHref || !slide.ctaLabel) return null
  // In-app links (vehicle detail pages) use the router; hyundaiusa.com links open in a new tab.
  return slide.ctaHref.startsWith('/') ? (
    <Link className="hero-slide__cta" to={slide.ctaHref}>
      {slide.ctaLabel}
    </Link>
  ) : (
    <a className="hero-slide__cta" href={slide.ctaHref} target="_blank" rel="noopener noreferrer">
      {slide.ctaLabel}
    </a>
  )
}

function HeroCarouselComponent({ slides }: HeroCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(() => !prefersReducedMotion())
  const [isInteracting, setIsInteracting] = useState(false)
  // Images are only requested once a slide is active or next up, then kept.
  const [loaded, setLoaded] = useState<Set<number>>(() => new Set([0, 1]))
  const pointerStartX = useRef<number | null>(null)
  const count = slides.length
  // The slide list can shrink (e.g. offer slide removed), so clamp during render.
  const current = count > 0 ? activeIndex % count : 0

  const goTo = useCallback(
    (index: number) => {
      const next = (index + count) % count
      setActiveIndex(next)
      setLoaded((loadedSet) =>
        loadedSet.has(next) && loadedSet.has((next + 1) % count) ? loadedSet : new Set([...loadedSet, next, (next + 1) % count]),
      )
    },
    [count],
  )

  useEffect(() => {
    if (!isPlaying || isInteracting || count < 2) return
    const timer = window.setTimeout(() => goTo(current + 1), AUTOPLAY_MS)
    return () => window.clearTimeout(timer)
  }, [current, count, goTo, isInteracting, isPlaying])

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    pointerStartX.current = event.clientX
  }

  const onPointerUp = (event: PointerEvent<HTMLElement>) => {
    if (pointerStartX.current === null) return
    const delta = event.clientX - pointerStartX.current
    pointerStartX.current = null
    if (Math.abs(delta) >= SWIPE_THRESHOLD_PX) goTo(current + (delta < 0 ? 1 : -1))
  }

  return (
    <section
      className="hero-home hero-home--expanded hero-carousel"
      aria-roledescription="carousel"
      aria-label="Featured Hyundai highlights"
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => setIsInteracting(false)}
      onFocusCapture={() => setIsInteracting(true)}
      onBlurCapture={() => setIsInteracting(false)}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
    >
      <div className="hero-carousel__track" aria-live={isPlaying && !isInteracting ? 'off' : 'polite'}>
        {slides.map((slide, index) => {
          const isActive = index === current
          return (
            <div
              key={slide.id}
              className={[
                'hero-slide',
                isActive ? 'is-active' : '',
                slide.variant === 'offer' ? 'hero-slide--offer' : '',
                slide.imageFit === 'contain' ? 'hero-slide--contain' : '',
              ].filter(Boolean).join(' ')}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${count}`}
              aria-hidden={!isActive}
              inert={!isActive}
            >
              {loaded.has(index) ? (
                <picture className="hero-slide__media">
                  {slide.mobileImageUrl ? <source media="(max-width: 640px)" srcSet={slide.mobileImageUrl} /> : null}
                  <img
                    src={slide.desktopImageUrl}
                    alt=""
                    loading={index === 0 ? 'eager' : 'lazy'}
                    decoding="async"
                    fetchPriority={index === 0 ? 'high' : 'auto'}
                  />
                </picture>
              ) : null}
              <div className="hero-text-scrim" aria-hidden="true" />

              <div className="hero-content hero-slide__content">
                {slide.eyebrow ? <p className="eyebrow">{slide.eyebrow}</p> : null}
                {slide.headline ? (index === 0 ? <h1>{slide.headline}</h1> : <h2 className="hero-slide__headline">{slide.headline}</h2>) : null}
                {slide.offers.length > 0 ? (
                  <div className="hero-slide__offers">
                    {slide.offers.map((offer, offerIndex) => (
                      <div className="hero-slide__offer" key={`${offer.amount}-${offerIndex}`}>
                        <strong>{offer.amount}</strong>
                        <span>{offer.details}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {slide.subhead ? <p className="hero-copy">{slide.subhead}</p> : null}
                {slide.body ? <p className="hero-slide__body">{slide.body}</p> : null}
                <SlideCta slide={slide} />
              </div>

              {slide.legal ? <p className="hero-slide__legal">{slide.legal}</p> : null}
            </div>
          )
        })}
      </div>

      {count > 1 ? (
        <div className="hero-carousel__controls">
          <button type="button" className="hero-carousel__button" onClick={() => goTo(current - 1)} aria-label="Previous slide">
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <div className="hero-carousel__dots">
            {slides.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                className={`hero-carousel__dot ${index === current ? 'is-active' : ''}`}
                onClick={() => goTo(index)}
                aria-label={`Go to slide ${index + 1}`}
                aria-current={index === current ? 'true' : undefined}
              />
            ))}
          </div>
          <button type="button" className="hero-carousel__button" onClick={() => goTo(current + 1)} aria-label="Next slide">
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hero-carousel__button"
            onClick={() => setIsPlaying((playing) => !playing)}
            aria-label={isPlaying ? 'Pause slideshow' : 'Play slideshow'}
          >
            {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>
        </div>
      ) : null}
    </section>
  )
}

export const HeroCarousel = memo(HeroCarouselComponent)
