import { vehicles as curatedVehicles, type Vehicle, type VehicleCategory } from '../src/data/hyundaiData.ts'
import { contentHash } from './hash.ts'
import type { HeroSlideRecord, OfferRecord, ScrapedHeroSlide, ScrapedOffer, ScrapedVehicle, VehicleRecord } from './types.ts'

/**
 * Converts scraped data into the app's `Vehicle` shape and builds the text that
 * gets embedded. Scraped fields (price, trims, specs, image, year) always win;
 * hand-curated content from src/data/hyundaiData.ts (FAQs, safety features,
 * awards, colors, blurbs) is kept for vehicles the app already knows about.
 */

const curatedById = new Map(curatedVehicles.map((vehicle) => [vehicle.id, vehicle]))

const DEFAULT_COLOR = 'linear-gradient(135deg, #56616f 0%, #c5ced7 50%, #2f3945 100%)'
const IMAGE_QUERY = 'qlt=85&hei=600&fmt=webp-alpha'

const fuelLabel: Record<ScrapedVehicle['fuelType'], string> = {
  gas: 'Gas',
  hybrid: 'Hybrid',
  'plug-in hybrid': 'Plug-in hybrid',
  electric: 'Electric',
}

const deriveCategory = (scraped: ScrapedVehicle): VehicleCategory => {
  if (scraped.isUpcoming) return 'Future Vehicles'
  if (scraped.isPerformance) return 'Performance'
  if (scraped.fuelType === 'electric' || scraped.fuelType === 'plug-in hybrid') return 'Hybrid and EV'
  return scraped.bodyStyle === 'Sedans' ? 'Sedans' : 'SUVs'
}

const deriveCollections = (scraped: ScrapedVehicle): VehicleCategory[] => {
  if (scraped.isUpcoming) return ['Future Vehicles']
  const collections = new Set<VehicleCategory>([scraped.bodyStyle === 'Sedans' ? 'Sedans' : 'SUVs'])
  if (scraped.fuelType !== 'gas') collections.add('Hybrid and EV')
  if (scraped.isPerformance) collections.add('Performance')
  return [...collections]
}

/** Must contain "hybrid"/"electric" so the SQL fuel filter (lower(powertrain) like …) keeps working. */
const derivePowertrain = (scraped: ScrapedVehicle) => {
  if (scraped.isUpcoming) {
    const fuel = scraped.fuelType === 'gas' ? '' : `${fuelLabel[scraped.fuelType].toLowerCase()} `
    return /concept/i.test(`${scraped.model} ${scraped.tagline ?? ''}`) ? `Concept ${fuel}vehicle` : `Upcoming ${fuel}vehicle`
  }
  const body = scraped.bodyStyle === 'Sedans' ? 'sedan' : 'SUV'
  const prefix = scraped.isPerformance ? `Performance ${fuelLabel[scraped.fuelType].toLowerCase()}` : fuelLabel[scraped.fuelType]
  return `${prefix} ${body}`
}

const deriveBaseModelId = (slug: string) =>
  slug.replace(/-(plug-in-hybrid|hybrid|hev|phev|electric|n)$/, '') || slug

const withImageParams = (url: string | undefined) => (url && !url.includes('?') ? `${url}?${IMAGE_QUERY}` : url)

export const toAppVehicle = (scraped: ScrapedVehicle): Vehicle => {
  const curated = curatedById.get(scraped.id)

  return {
    ...curated,
    id: scraped.id,
    year: scraped.year,
    model: scraped.model,
    baseModelId: curated?.baseModelId ?? deriveBaseModelId(scraped.slug),
    category: curated?.category ?? deriveCategory(scraped),
    collections: curated?.collections ?? deriveCollections(scraped),
    powertrain: curated?.powertrain ?? derivePowertrain(scraped),
    msrp: scraped.msrp,
    shownPrice: scraped.shownPrice,
    href: scraped.sourceUrl,
    blurb: curated?.blurb ?? scraped.tagline ?? `${scraped.year} ${scraped.model}`,
    color: curated?.color ?? DEFAULT_COLOR,
    tagline: scraped.tagline ?? curated?.tagline,
    horsepower: scraped.horsepower ?? curated?.horsepower,
    torque: scraped.torque ?? curated?.torque,
    mpg: scraped.mpg ?? curated?.mpg,
    seating: scraped.seating ?? curated?.seating,
    drivetrain: scraped.drivetrain ?? curated?.drivetrain,
    wheelSize: scraped.wheelSize ?? curated?.wheelSize,
    trims: scraped.trims.length > 0 ? scraped.trims : curated?.trims,
    sourceImageUrl: withImageParams(scraped.imageUrl) ?? curated?.sourceImageUrl,
    heroVideoUrl: scraped.heroVideoUrl ?? curated?.heroVideoUrl,
    heroPosterUrl: scraped.heroPosterUrl ?? curated?.heroPosterUrl,
    heroImageUrl: scraped.heroImageUrl ?? curated?.heroImageUrl,
    // The model page lists every SmartSense feature; the curated list is only a fallback.
    safetyFeatures: scraped.safetyFeatures?.length ? scraped.safetyFeatures : curated?.safetyFeatures,
  }
}

const usd = (value: number) => `$${value.toLocaleString('en-US')}`

/** Text embedded for semantic search over vehicles. */
export const vehicleSearchDocument = (vehicle: Vehicle) =>
  [
    `${vehicle.year} ${vehicle.model}`,
    vehicle.category,
    vehicle.powertrain,
    vehicle.tagline,
    vehicle.blurb,
    vehicle.msrp > 0 ? `starting MSRP ${usd(vehicle.msrp)}` : 'pricing not yet announced',
    vehicle.trims?.length ? `trims: ${vehicle.trims.map((trim) => `${trim.name} ${usd(trim.msrp)}`).join(', ')}` : '',
    vehicle.horsepower ? `${vehicle.horsepower} horsepower` : '',
    vehicle.mpg ? `fuel economy ${vehicle.mpg}` : '',
    vehicle.seating ? `seats ${vehicle.seating}` : '',
    vehicle.drivetrain ? `drivetrain ${vehicle.drivetrain}` : '',
  ]
    .filter(Boolean)
    .map((part) => String(part).trim().replace(/\.+$/, ''))
    .join('. ')

/** Text embedded for semantic search over offers. */
export const offerSearchDocument = (offer: ScrapedOffer) =>
  [
    `${offer.modelYear ?? ''} ${offer.model} ${offer.variant ?? ''}`.replace(/\s+/g, ' ').trim(),
    `${offer.offerType.replace('_', ' ')} offer: ${offer.title}`,
    offer.validTo ? `valid ${offer.validFrom ?? ''} to ${offer.validTo}`.replace(/\s+/g, ' ') : '',
    `region ${offer.region}`,
    offer.details.slice(0, 1500),
  ]
    .filter(Boolean)
    .join('. ')

/**
 * `embeddingKey` (provider:model:dimensions) is part of the hash so switching the
 * embedding model automatically re-embeds every row on the next run.
 */
export const buildVehicleRecord = (scraped: ScrapedVehicle, embeddingKey: string): VehicleRecord => {
  const vehicle = toAppVehicle(scraped)
  const searchDocument = vehicleSearchDocument(vehicle)
  return {
    id: vehicle.id,
    vehicle,
    sourceUrl: scraped.sourceUrl,
    searchDocument,
    contentHash: contentHash({ vehicle, sourceUrl: scraped.sourceUrl, searchDocument, embeddingKey }),
  }
}

export const buildOfferRecord = (offer: ScrapedOffer, embeddingKey: string): OfferRecord => {
  const searchDocument = offerSearchDocument(offer)
  return { ...offer, searchDocument, contentHash: contentHash({ offer, searchDocument, embeddingKey }) }
}

/** Hero slides are not embedded, so the embedding key is not part of their hash. */
export const buildHeroSlideRecord = (slide: ScrapedHeroSlide): HeroSlideRecord => ({ ...slide, contentHash: contentHash(slide) })
