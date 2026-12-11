import type { FilterState, UIAction } from '../../shared/agent.js'
import { describeOffer, formatOfferDate, sortOffers } from '../../shared/offers.js'
import { getCatalogVehicle } from '../catalogStore.js'
import type { OfferSearchHit } from '../storage.js'

export type OfferType = 'lease' | 'finance' | 'cash' | 'special_program'

export type OfferQuery = { offerType?: OfferType; aprMax?: number }

// Nouns and phrases that clearly ask about deals. The verb "offer" ("what does X offer?") is excluded on purpose.
const offerPatterns = [
  /\b(deals?|incentives?|rebates?|discounts?|promotions?|promos?|cash ?back|bonus cash|apr)\b/i,
  /\b(current|special|any|best|latest|lease|leasing|finance|financing|cash|monthly)\s+(offers?|deals?|specials?)\b/i,
  /\boffers\b/i,
  /\b(lease|leasing)\b/i,
  /\bfinanc(e|ing)\s+(options?|rates?)\b/i,
  /\b0\s?%/,
]

/** Returns the offer question details, or null when the prompt is not about offers. */
export const detectOfferQuery = (prompt: string): OfferQuery | null => {
  if (!offerPatterns.some((pattern) => pattern.test(prompt))) return null
  if (/\b(lease|leasing)\b/i.test(prompt)) return { offerType: 'lease' }
  if (/\b(apr|financ(e|ing)|0\s?%)/i.test(prompt)) {
    // "0% APR", "under 2.9% financing" -> only offers at or below that rate.
    const rate = prompt.match(/(\d+(?:\.\d+)?)\s?%/)
    return rate ? { offerType: 'finance', aprMax: Number(rate[1]) } : { offerType: 'finance' }
  }
  if (/\b(cash ?back|rebates?|discounts?|bonus cash)\b/i.test(prompt)) return { offerType: 'cash' }
  return {}
}

const typeWord: Record<OfferType, string> = { lease: 'lease', finance: 'financing', cash: 'cash', special_program: 'special program' }

const vehicleName = (vehicleId: string, fallbackModel: string) => {
  const vehicle = getCatalogVehicle(vehicleId)
  return vehicle ? `${vehicle.year} ${vehicle.model}` : fallbackModel
}

const uniqueDescriptions = (hits: OfferSearchHit[], max: number) =>
  [...new Set(sortOffers(hits).map((hit) => describeOffer(hit)))].slice(0, max)

/** Natural-language answer built only from retrieved rows (never invented numbers). */
export const summarizeOffers = (hits: OfferSearchHit[], query: OfferQuery, singleVehicleId?: string) => {
  const rate = query.aprMax === undefined ? '' : query.aprMax === 0 ? '0% APR ' : `${query.aprMax}% APR or lower `
  const kind = query.offerType ? `${rate}${typeWord[query.offerType]} ` : ''
  if (hits.length === 0) {
    const scope = singleVehicleId ? ` on the ${vehicleName(singleVehicleId, 'selected vehicle')}` : ''
    return `I couldn't find any current ${kind}offers${scope} right now. Offers change monthly, so check back soon.`
  }

  const regions = [...new Set(hits.map((hit) => hit.region))].join(', ')
  const latestEnd = sortOffers(hits).map((hit) => hit.validTo).find(Boolean) ?? null
  const until = formatOfferDate(latestEnd)
  const footer = `Offers shown for ${regions}${until ? `, valid through ${until}` : ''}. For well-qualified buyers; offers vary by region.`

  if (singleVehicleId) {
    return `Current ${kind}offers on the ${vehicleName(singleVehicleId, hits[0].model)}: ${uniqueDescriptions(hits, 3).join('; ')}. ${footer}`
  }

  const bestPerVehicle = new Map<string, OfferSearchHit>()
  for (const hit of sortOffers(hits)) {
    if (!bestPerVehicle.has(hit.vehicleId)) bestPerVehicle.set(hit.vehicleId, hit)
  }
  const highlights = [...bestPerVehicle.values()]
    .slice(0, 3)
    .map((hit) => `${vehicleName(hit.vehicleId, hit.model)}: ${describeOffer(hit)}`)
  return `Showing ${bestPerVehicle.size} vehicle${bestPerVehicle.size === 1 ? '' : 's'} with current ${kind}offers. Top deals: ${highlights.join('; ')}. ${footer}`
}

/**
 * Website action for an offer answer: open the vehicle's detail page (which lists its
 * offers) for a single vehicle, otherwise filter the grid to vehicles with matching offers.
 */
export const buildOfferUiAction = (
  vehicleIds: string[],
  singleVehicleId: string | undefined,
  availableTools: string[],
): UIAction | null => {
  if (singleVehicleId && availableTools.includes('navigate')) {
    return { type: 'navigate', url: `/vehicles/${singleVehicleId}` }
  }
  if (vehicleIds.length > 0 && availableTools.includes('update_vehicle_filters')) {
    const filters: FilterState = { ids: vehicleIds }
    return { type: 'update_vehicle_filters', filters }
  }
  return null
}

export const uniqueVehicleIds = (hits: OfferSearchHit[]) => [...new Set(sortOffers(hits).map((hit) => hit.vehicleId))]
