import { createHash } from 'node:crypto'
import type { ScraperSession } from '../browser.ts'
import { scraperConfig } from '../config.ts'
import { createLogger } from '../logger.ts'
import type { OfferType, ScrapedOffer } from '../types.ts'
import type { AttemptLog } from './vehicles.ts'

const log = createLogger('extract.offers')

// ---- Shapes of the offers JSON (only the fields we use) -------------------

type ApiOfferCard = {
  offerType?: string
  offerDisplayName?: string
  modelName?: string
  modelYear?: number
  trimName?: string | null
  trimCode?: string | null
  drivetrainName?: string | null
  header?: string | null
  headerPrefix?: string | null
  headerSuffix?: string | null
  offerDetails?: string | null
  startDate?: string | null
  endDate?: string | null
  apr?: number | null
  term?: number | null
  price?: number | null
  bonusCash?: number | null
  monthlyPayment?: number | null
  dueAtSigning?: number | null
  incentiveNumber?: string | null
  visible?: boolean
}

type ApiSpecialProgram = {
  title?: string
  header?: string | null
  subheader?: string | null
  offerDetails?: string | null
  startDate?: string | null
  endDate?: string | null
  rebateAmount?: number | null
  incentiveNumber?: string | null
  visible?: boolean
}

type ApiOffersPayload = {
  status?: string
  data?: Array<{
    state?: string
    region?: string
    landingPageUrl?: string
    years?: Array<{
      modelYear?: number
      vehicles?: Array<{ modelName?: string; cardOrder?: Record<string, unknown> | null }>
    }>
    specialPrograms?: ApiSpecialProgram[] | null
  }>
}

export type OfferScrapeResult = {
  offers: ScrapedOffer[]
  /** Regions whose offers were fully read. Only these regions are deactivated. */
  completeRegions: string[]
  attempts: AttemptLog[]
}

// ---- Helpers --------------------------------------------------------------

const offerTypeMap: Record<string, OfferType> = { LEASE: 'lease', APR: 'finance', CASH: 'cash' }

export const stripHtml = (value: string | null | undefined) =>
  (value ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

/** "12/05/2026" -> "2026-12-05"; returns null for anything unparseable. */
export const toIsoDate = (value: string | null | undefined) => {
  const match = (value ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!match) return null
  const [, month, day, year] = match
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

const money = (value: number) => `$${value.toLocaleString('en-US')}`

const numberOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

/**
 * The API's dueAtSigning field sometimes holds the first payment instead ("$0 due at lease
 * signing" with dueAtSigning=359), so the amount stated in the offer text wins.
 */
export const readDueAtSigning = (card: { header?: string | null; offerDetails?: string | null; dueAtSigning?: number | null }) => {
  for (const text of [card.header, card.offerDetails]) {
    const match = stripHtml(text).match(/\$([\d,]+(?:\.\d+)?) due at (?:lease )?signing/i)
    if (match) return Number(match[1].replace(/,/g, ''))
  }
  return numberOrNull(card.dueAtSigning)
}

const stableId = (...parts: Array<string | number | null | undefined>) =>
  createHash('sha256').update(parts.map((part) => String(part ?? '')).join('|')).digest('hex').slice(0, 32)

export const normalizeModelName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const isOfferCard = (value: unknown): value is ApiOfferCard =>
  Boolean(value) && typeof value === 'object' && typeof (value as ApiOfferCard).offerType === 'string'

/** Builds a short human headline, e.g. "$359/mo lease for 36 months, $0 due at signing". */
const headlineFor = (type: OfferType, card: ApiOfferCard) => {
  if (type === 'lease' && card.monthlyPayment != null) {
    const signing = card.dueAtSigning != null ? `, ${money(card.dueAtSigning)} due at signing` : ''
    return `${money(card.monthlyPayment)}/mo lease for ${card.term ?? '?'} months${signing}`
  }
  if (type === 'finance' && card.apr != null) {
    return `${card.apr}% APR financing for up to ${card.term ?? '?'} months`
  }
  if (type === 'cash' && card.price != null) {
    return `${stripHtml(card.headerPrefix)} ${money(card.price)} ${stripHtml(card.header)}`.trim()
  }
  return stripHtml(card.header) || stripHtml(card.offerDisplayName) || 'Offer'
}

export const mapOfferCard = (
  card: ApiOfferCard,
  cardKey: string,
  region: string,
  sourceUrl: string,
  resolveVehicleId: (modelName: string) => string | null,
): ScrapedOffer | null => {
  const type = offerTypeMap[(card.offerType ?? '').toUpperCase()]
  if (!type || !card.modelName || card.visible === false) return null

  const trim = card.trimName && card.trimName.toUpperCase() !== 'ALL' ? card.trimName : null
  const drivetrain = card.drivetrainName && card.drivetrainName.toUpperCase() !== 'ALL' ? card.drivetrainName : null
  const modelYear = numberOrNull(card.modelYear)

  return {
    id: stableId(region, card.incentiveNumber, modelYear, normalizeModelName(card.modelName), type, card.trimCode, cardKey),
    vehicleId: resolveVehicleId(card.modelName),
    region,
    model: card.modelName.trim(),
    modelYear,
    variant: [trim, drivetrain].filter(Boolean).join(' ') || null,
    offerType: type,
    title: headlineFor(type, card),
    details: stripHtml(card.offerDetails).slice(0, 4000),
    amount: type === 'cash' ? numberOrNull(card.price) : numberOrNull(card.bonusCash) || null,
    apr: numberOrNull(card.apr),
    termMonths: numberOrNull(card.term),
    monthlyPayment: numberOrNull(card.monthlyPayment),
    dueAtSigning: type === 'lease' ? readDueAtSigning(card) : numberOrNull(card.dueAtSigning),
    validFrom: toIsoDate(card.startDate),
    validTo: toIsoDate(card.endDate),
    imageUrl: null,
    sourceUrl,
  }
}

export const mapSpecialProgram = (program: ApiSpecialProgram, region: string, sourceUrl: string): ScrapedOffer | null => {
  if (!program.title || program.visible === false) return null
  const amount = numberOrNull(program.rebateAmount)
  return {
    id: stableId(region, 'special', program.incentiveNumber, program.title),
    vehicleId: null,
    region,
    model: 'Eligible models',
    modelYear: null,
    variant: null,
    offerType: 'special_program',
    title: [program.title, amount != null ? `${money(amount)}` : null, stripHtml(program.header)].filter(Boolean).join(' - '),
    details: [stripHtml(program.subheader), stripHtml(program.offerDetails)].filter(Boolean).join(' ').slice(0, 4000),
    amount,
    apr: null,
    termMonths: null,
    monthlyPayment: null,
    dueAtSigning: null,
    validFrom: toIsoDate(program.startDate),
    validTo: toIsoDate(program.endDate),
    imageUrl: null,
    sourceUrl,
  }
}

/** Flattens one offers API payload into offer rows. Exported for unit tests. */
export const parseOffersPayload = (payload: ApiOffersPayload, resolveVehicleId: (modelName: string) => string | null) => {
  if (payload.status !== 'success' || !Array.isArray(payload.data) || payload.data.length === 0) {
    throw new Error(`Offers API returned status "${payload.status ?? 'unknown'}" with no data`)
  }

  const offers: ScrapedOffer[] = []
  const regions: string[] = []
  for (const block of payload.data) {
    const region = block.state || block.region || 'unknown'
    const sourceUrl = block.landingPageUrl || scraperConfig.pages.offers
    regions.push(region)

    for (const year of block.years ?? []) {
      for (const vehicle of year.vehicles ?? []) {
        for (const [cardKey, card] of Object.entries(vehicle.cardOrder ?? {})) {
          if (!isOfferCard(card)) continue
          const offer = mapOfferCard(card, cardKey, region, sourceUrl, resolveVehicleId)
          if (offer) offers.push(offer)
        }
      }
    }

    for (const program of block.specialPrograms ?? []) {
      const offer = mapSpecialProgram(program, region, sourceUrl)
      if (offer) offers.push(offer)
    }
  }
  return { offers, regions }
}

// ---- Entry point ---------------------------------------------------------

export const scrapeOffers = async (
  session: ScraperSession,
  resolveVehicleId: (modelName: string) => string | null,
): Promise<OfferScrapeResult> => {
  const attempts: AttemptLog[] = []
  const byId = new Map<string, ScrapedOffer>()
  const completeRegions = new Set<string>()

  for (const zip of scraperConfig.offersZips) {
    const url = scraperConfig.api.offersByZip(zip)
    try {
      const payload = await session.fetchJson<ApiOffersPayload>(url)
      const { offers, regions } = parseOffersPayload(payload, resolveVehicleId)
      for (const offer of offers) byId.set(offer.id, offer)
      for (const region of regions) completeRegions.add(region)
      attempts.push({ url, ok: true })
      log.info('offers loaded', { zip, regions, count: offers.length })
    } catch (error) {
      attempts.push({ url, ok: false, error: String(error) })
      log.error('offers request failed', { zip, error })
    }
  }

  return { offers: [...byId.values()], completeRegions: [...completeRegions], attempts }
}
