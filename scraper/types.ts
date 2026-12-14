import type { Vehicle, VehicleTrim } from '../src/data/hyundaiData.ts'

export type FuelType = 'gas' | 'hybrid' | 'plug-in hybrid' | 'electric'

export type ScrapedTrim = VehicleTrim

/** A vehicle as read from the site, before it is merged with curated app content. */
export type ScrapedVehicle = {
  id: string
  slug: string
  year: number
  model: string
  bodyStyle: 'SUVs' | 'Sedans' | 'Future Vehicles'
  fuelType: FuelType
  isPerformance: boolean
  isUpcoming: boolean
  msrp: number
  shownPrice: number
  sourceUrl: string
  imageUrl?: string
  tagline?: string
  trims: ScrapedTrim[]
  horsepower?: number
  torque?: string
  mpg?: string
  seating?: number
  drivetrain?: string
  wheelSize?: string
  /** Progressive MP4 of the model page's hero video (Scene7). */
  heroVideoUrl?: string
  heroPosterUrl?: string
  /** Full-bleed lifestyle photo from the model page hero. */
  heroImageUrl?: string
  /** Hyundai SmartSense features listed on the model page. */
  safetyFeatures?: NonNullable<Vehicle['safetyFeatures']>
  /** 'api' or 'dom': recorded for observability. */
  source: 'api' | 'dom'
}

export type OfferType = 'lease' | 'finance' | 'cash' | 'special_program'

export type ScrapedOffer = {
  id: string
  vehicleId: string | null
  region: string
  model: string
  modelYear: number | null
  variant: string | null
  offerType: OfferType
  title: string
  details: string
  amount: number | null
  apr: number | null
  termMonths: number | null
  monthlyPayment: number | null
  dueAtSigning: number | null
  /** ISO dates (YYYY-MM-DD). */
  validFrom: string | null
  validTo: string | null
  imageUrl: string | null
  sourceUrl: string
}

/** Row ready to be written to vehicle_catalog. */
export type VehicleRecord = {
  id: string
  vehicle: Vehicle
  sourceUrl: string
  searchDocument: string
  contentHash: string
}

/** Row ready to be written to vehicle_offers. */
export type OfferRecord = ScrapedOffer & {
  searchDocument: string
  contentHash: string
}

export type HeroSlideOffer = { amount: string; details: string }

/** One slide of the homepage hero carousel. */
export type ScrapedHeroSlide = {
  id: string
  position: number
  variant: 'offer' | 'standard'
  eyebrow: string | null
  headline: string | null
  subhead: string | null
  body: string | null
  offers: HeroSlideOffer[]
  ctaLabel: string | null
  ctaHref: string | null
  desktopImageUrl: string
  mobileImageUrl: string | null
  legal: string | null
  sourceUrl: string
}

export type HeroSlideRecord = ScrapedHeroSlide & { contentHash: string }

export type PageResult<T> =
  | { ok: true; url: string; items: T[] }
  | { ok: false; url: string; error: string }

export type RunSummary = {
  startedAt: string
  finishedAt?: string
  durationMs?: number
  dryRun: boolean
  status: 'success' | 'failed' | 'aborted'
  pagesScraped: number
  pagesFailed: number
  failedPages: Array<{ url: string; error: string }>
  vehicles: SyncCounts
  offers: SyncCounts
  heroSlides: SyncCounts
  embeddingsCreated: number
  abortReason?: string
}

export type SyncCounts = {
  scanned: number
  added: number
  updated: number
  unchanged: number
  deactivated: number
  failed: number
}

export const emptyCounts = (): SyncCounts => ({
  scanned: 0,
  added: 0,
  updated: 0,
  unchanged: 0,
  deactivated: 0,
  failed: 0,
})
