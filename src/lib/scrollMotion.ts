import { useEffect, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Fades/slides `.reveal` elements in as they scroll into view. The root gets
 * `motion-ready` first, so without JS (or with reduced motion) content is never hidden.
 * Change `resetKey` when new `.reveal` elements may have been rendered.
 */
export const useRevealOnScroll = (rootRef: RefObject<HTMLElement | null>, resetKey: string) => {
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const targets = [...root.querySelectorAll<HTMLElement>('.reveal:not(.is-visible)')]
    if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
      targets.forEach((target) => target.classList.add('is-visible'))
      return
    }

    root.classList.add('motion-ready')
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    )
    targets.forEach((target) => observer.observe(target))
    return () => observer.disconnect()
  }, [rootRef, resetKey])
}

/** Id of the section currently under the sticky nav, for highlighting the active link. */
export const useScrollSpy = (ids: string[], offsetPx = 140) => {
  const [activeId, setActiveId] = useState(ids[0] ?? '')
  const key = ids.join('|')

  useEffect(() => {
    if (typeof window === 'undefined') return
    const sectionIds = key ? key.split('|') : []
    let frame = 0
    const update = () => {
      frame = 0
      let current = sectionIds[0] ?? ''
      for (const id of sectionIds) {
        const element = document.getElementById(id)
        if (element && element.getBoundingClientRect().top - offsetPx <= 0) current = id
      }
      setActiveId(current)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [key, offsetPx])

  return activeId
}

/**
 * Writes page scroll progress (`--scroll-progress`, 0..1) and a hero parallax offset
 * (`--hero-parallax`, px) as CSS variables on the root, without re-rendering React.
 */
export const useScrollCssVars = (rootRef: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const root = rootRef.current
    if (!root || typeof window === 'undefined') return
    const reduced = prefersReducedMotion()
    let frame = 0
    const update = () => {
      frame = 0
      const scrollable = document.documentElement.scrollHeight - window.innerHeight
      const progress = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0
      root.style.setProperty('--scroll-progress', progress.toFixed(4))
      root.style.setProperty('--hero-parallax', reduced ? '0px' : `${Math.min(window.scrollY, 900) * 0.3}px`)
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [rootRef])
}

/** Pointer handler that moves a soft highlight (`--mx`/`--my`) inside any `.spotlight` card. */
export const trackSpotlight = (event: ReactPointerEvent<HTMLElement>) => {
  const card = (event.target as Element | null)?.closest<HTMLElement>('.spotlight')
  if (!card) return
  const rect = card.getBoundingClientRect()
  card.style.setProperty('--mx', `${event.clientX - rect.left}px`)
  card.style.setProperty('--my', `${event.clientY - rect.top}px`)
}

export const scrollToSection = (id: string) => {
  const element = document.getElementById(id)
  if (!element) return
  element.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
}
