import { useSyncExternalStore } from 'react'
import type { Vehicle } from '../data/hyundaiData'
import type { HeroSlide } from '../../shared/hero'
import { formatOfferDate, formatUsd, sortOffers } from '../../shared/offers'

/**
 * Homepage hero slides from GET /api/home/hero (scraped daily). An empty list means
 * "use the built-in hero video", which is also what happens if the request fails.
 */

const HERO_ENDPOINT = '/api/home/hero'
const TIMEOUT_MS = 5_000

let current: HeroSlide[] = []
let loadPromise: Promise<HeroSlide[]> | null = null
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getSlides = () => current

const setSlides = (next: HeroSlide[]) => {
  current = next
  for (const listener of listeners) listener()
}

export const useHeroSlides = () => useSyncExternalStore(subscribe, getSlides, getSlides)

const isHeroSlide = (value: unknown): value is HeroSlide => {
  if (!value || typeof value !== 'object') return false
  const slide = value as Partial<HeroSlide>
  return typeof slide.id === 'string' && typeof slide.desktopImageUrl === 'string' && /^https:\/\//.test(slide.desktopImageUrl) && Array.isArray(slide.offers)
}

export const fetchHeroSlides = async (timeoutMs = TIMEOUT_MS): Promise<HeroSlide[]> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(HERO_ENDPOINT, { signal: controller.signal, headers: { Accept: 'application/json' } })
    if (!response.ok) return []
    const payload = (await response.json()) as { slides?: unknown }
    return Array.isArray(payload.slides) ? payload.slides.filter(isHeroSlide) : []
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

/** Loads once per page load; safe to call from several components. */
export const loadHeroSlides = () => {
  loadPromise ??= fetchHeroSlides().then((slides) => {
    if (slides.length > 0) setSlides(slides)
    return current
  })
  return loadPromise
}

export const resetHeroSlides = () => {
  loadPromise = null
  setSlides([])
}

/**
 * A slide built from our own offers data: the single best current deal across the
 * lineup. Returns null when no vehicle has an offer.
 */
export const buildOfferSlide = (vehicles: Vehicle[]): HeroSlide | null => {
  const candidates = vehicles
    .filter((vehicle) => vehicle.category !== 'Future Vehicles' && vehicle.sourceImageUrl && vehicle.offers?.length)
    .map((vehicle) => ({ vehicle, offer: sortOffers(vehicle.offers ?? [])[0] }))
  const best = sortOffers(candidates.map((candidate) => ({ ...candidate.offer, vehicle: candidate.vehicle })))[0]
  if (!best) return null

  const { vehicle } = best
  const amount =
    best.offerType === 'finance' && best.apr !== null
      ? { amount: `${best.apr}%`, details: `APR financing for up to ${best.termMonths ?? '?'} months` }
      : best.offerType === 'lease' && best.monthlyPayment !== null
        ? { amount: `${formatUsd(best.monthlyPayment)}/mo`, details: `Lease for ${best.termMonths ?? '?'} months` }
        : best.amount !== null
          ? { amount: formatUsd(best.amount), details: 'In savings' }
          : null
  if (!amount) return null

  const validTo = formatOfferDate(best.validTo)
  return {
    id: `offer-${vehicle.id}`,
    variant: 'offer',
    eyebrow: 'Current offer',
    headline: `${vehicle.year} ${vehicle.model}`,
    subhead: null,
    body: [validTo ? `Through ${validTo}.` : null, `Offers shown for ${best.region}.`, 'For well-qualified buyers.'].filter(Boolean).join(' '),
    offers: [amount],
    ctaLabel: 'View offers',
    ctaHref: `/vehicles/${vehicle.id}#offers`,
    desktopImageUrl: vehicle.sourceImageUrl as string,
    mobileImageUrl: null,
    legal: 'Offers vary by region and are subject to change. See dealer for details.',
    imageFit: 'contain',
  }
}

/** Scraped slides, plus our generated offer slide as slide 2 when the site has no offer slide. */
export const withOfferSlide = (slides: HeroSlide[], vehicles: Vehicle[]) => {
  if (slides.length === 0 || slides.some((slide) => slide.variant === 'offer')) return slides
  const offerSlide = buildOfferSlide(vehicles)
  return offerSlide ? [slides[0], offerSlide, ...slides.slice(1)] : slides
}
