import type { Vehicle } from '../src/data/hyundaiData.ts'
import type { HeroSlide } from '../shared/hero.js'
import { loadHeroSlides } from './storage.js'

const CACHE_MS = 5 * 60_000
const RETRY_AFTER_FAILURE_MS = 60_000

let cached: { slides: HeroSlide[]; at: number } | null = null

/** Hero slides change at most once a day, so a short in-memory cache avoids a query per page view. */
export const getCachedHeroSlides = async () => {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.slides
  try {
    const slides = await loadHeroSlides()
    cached = { slides, at: Date.now() }
    return slides
  } catch (error) {
    // Serve the last good slides (or none) and wait a minute before asking the database again.
    cached = { slides: cached?.slides ?? [], at: Date.now() - CACHE_MS + RETRY_AFTER_FAILURE_MS }
    throw error
  }
}

export const resetHeroSlideCache = () => {
  cached = null
}

const normalizeUrl = (value: string) => value.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase()

/** Links to a vehicle page we have in the catalog open our own detail page instead of hyundaiusa.com. */
export const toInAppHref = (href: string | null, vehicles: Vehicle[]) => {
  if (!href) return null
  const target = normalizeUrl(href)
  const vehicle = vehicles.find((candidate) => candidate.category !== 'Future Vehicles' && normalizeUrl(candidate.href) === target)
  return vehicle ? `/vehicles/${vehicle.id}` : href
}
