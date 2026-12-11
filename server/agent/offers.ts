import type { FilterState, UIAction } from '../../shared/agent.js'
import { describeOffer, formatOfferDate, formatUsd, sortOffers } from '../../shared/offers.js'
import { getCatalogVehicle, getCatalogVehicles } from '../catalogStore.js'
import type { OfferSearchHit } from '../storage.js'

export type OfferType = 'lease' | 'finance' | 'cash' | 'special_program'

/** What the user asked to optimise for, e.g. "max savings" or "cheapest lease". */
export type OfferRank = 'max_savings' | 'lowest_payment' | 'lowest_apr'

export type OfferQuery = {
  offerType?: OfferType
  /** "0% APR" -> 0; only finance offers at or below this rate. */
  aprMax?: number
  /** "for 60 months" -> 60. */
  termMonths?: number
  /** "lease under $300/mo" -> 300. */
  monthlyMax?: number
  rank?: OfferRank
}

// Nouns and phrases that clearly ask about deals. The verb "offer" ("what does X offer?") is excluded on purpose.
const offerPatterns = [
  /\b(deals?|incentives?|rebates?|discounts?|promotions?|promos?|cash ?back|bonus cash|apr|savings)\b/i,
  /\b(current|special|any|best|latest|lease|leasing|finance|financing|cash|monthly)\s+(offers?|deals?|specials?)\b/i,
  /\boffers\b/i,
  /\b(lease|leasing)\b/i,
  /\bfinanc(e|ing)\s+(options?|rates?)\b/i,
  /\bsav(e|es|ing) (the )?(most|more|money)\b/i,
  /\b0\s?%/,
]

const readTermMonths = (prompt: string) => {
  const match = prompt.match(/\b(\d{2})\s?-?\s?(?:mo|mos|month|months)\b/i)
  const months = match ? Number(match[1]) : NaN
  return months >= 12 && months <= 96 ? months : undefined
}

const readMonthlyMax = (prompt: string) => {
  const match = prompt.match(/\$\s?([\d,]{2,5})/)
  const amount = match ? Number(match[1].replace(/,/g, '')) : NaN
  // Lease payments are a few hundred dollars; larger figures are vehicle prices, not payments.
  return amount > 0 && amount < 2000 ? amount : undefined
}

/** Returns the offer question details, or null when the prompt is not about offers. */
export const detectOfferQuery = (prompt: string): OfferQuery | null => {
  if (!offerPatterns.some((pattern) => pattern.test(prompt))) return null
  const termMonths = readTermMonths(prompt)

  if (/\b(lease|leasing)\b/i.test(prompt)) {
    const cheapest = /\b(cheapest|lowest|least expensive|best)\b/i.test(prompt)
    return {
      offerType: 'lease',
      ...(termMonths ? { termMonths } : {}),
      ...(readMonthlyMax(prompt) ? { monthlyMax: readMonthlyMax(prompt) } : {}),
      ...(cheapest ? { rank: 'lowest_payment' as const } : {}),
    }
  }

  if (/\b(savings|cash ?back|rebates?|discounts?|bonus cash)\b/i.test(prompt) || /\bsav(e|es|ing) (the )?(most|more|money)\b/i.test(prompt)) {
    const biggest = /\b(max(imum)?|most|biggest|largest|highest|best|top|greatest)\b/i.test(prompt)
    return { offerType: 'cash', ...(biggest ? { rank: 'max_savings' as const } : {}) }
  }

  if (/\b(apr|financ(e|ing)|0\s?%)/i.test(prompt)) {
    // "0% APR", "under 2.9% financing" -> only offers at or below that rate.
    const rate = prompt.match(/(\d+(?:\.\d+)?)\s?%/)
    const lowest = /\b(lowest|best|cheapest)\b/i.test(prompt)
    return {
      offerType: 'finance',
      ...(rate ? { aprMax: Number(rate[1]) } : {}),
      ...(termMonths ? { termMonths } : {}),
      ...(lowest ? { rank: 'lowest_apr' as const } : {}),
    }
  }

  return {}
}

const typeWord: Record<OfferType, string> = { lease: 'lease', finance: 'financing', cash: 'savings', special_program: 'special program' }

const describeQuery = (query: OfferQuery) => {
  if (!query.offerType) return ''
  const rate = query.aprMax === undefined ? '' : query.aprMax === 0 ? '0% APR ' : `${query.aprMax}% APR or lower `
  const term = query.termMonths ? ` for ${query.termMonths} months` : ''
  const cap = query.monthlyMax !== undefined ? ` under ${formatUsd(query.monthlyMax)}/mo` : ''
  return `${rate}${typeWord[query.offerType]}${term}${cap} `
}

const vehicleName = (vehicleId: string, fallbackModel: string) => {
  const vehicle = getCatalogVehicle(vehicleId)
  return vehicle ? `${vehicle.year} ${vehicle.model}` : fallbackModel
}

const uniqueDescriptions = (hits: OfferSearchHit[], max: number) =>
  [...new Set(sortOffers(hits).map((hit) => describeOffer(hit)))].slice(0, max)

/** Best offer per vehicle, best vehicle first (biggest savings, lowest payment, lowest APR). */
const bestPerVehicle = (hits: OfferSearchHit[]) => {
  const best = new Map<string, OfferSearchHit>()
  for (const hit of sortOffers(hits)) {
    if (!best.has(hit.vehicleId)) best.set(hit.vehicleId, hit)
  }
  return [...best.values()]
}

export const uniqueVehicleIds = (hits: OfferSearchHit[]) => bestPerVehicle(hits).map((hit) => hit.vehicleId)

const rankLead: Record<OfferRank, string> = {
  max_savings: 'The biggest savings right now',
  lowest_payment: 'The lowest lease payment right now',
  lowest_apr: 'The lowest APR right now',
}

/** Natural-language answer built only from retrieved rows (never invented numbers). */
export const summarizeOffers = (hits: OfferSearchHit[], query: OfferQuery, singleVehicleId?: string) => {
  const kind = describeQuery(query)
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

  const ranked = bestPerVehicle(hits)
  const count = `${ranked.length} vehicle${ranked.length === 1 ? '' : 's'}`
  if (query.rank) {
    const [top, ...rest] = ranked
    const runnersUp = rest.slice(0, 2).map((hit) => `${vehicleName(hit.vehicleId, hit.model)} (${describeOffer(hit)})`)
    return (
      `${rankLead[query.rank]}: ${describeOffer(top)} on the ${vehicleName(top.vehicleId, top.model)}, highlighted below.` +
      `${runnersUp.length ? ` Next best: ${runnersUp.join('; ')}.` : ''} Showing all ${count} with ${kind}offers. ${footer}`
    )
  }

  const highlights = ranked.slice(0, 3).map((hit) => `${vehicleName(hit.vehicleId, hit.model)}: ${describeOffer(hit)}`)
  return `Showing ${count} with current ${kind}offers. Top deals: ${highlights.join('; ')}. ${footer}`
}

/**
 * Website action for an offer answer: open the vehicle's detail page (which lists its
 * offers) for a single vehicle, otherwise filter the grid to vehicles with matching offers.
 * When the user asked for the best deal, the winner is highlighted in the grid.
 */
export const buildOfferUiAction = (
  vehicleIds: string[],
  singleVehicleId: string | undefined,
  availableTools: string[],
  highlightBest = false,
): UIAction | null => {
  if (singleVehicleId && availableTools.includes('navigate')) {
    return { type: 'navigate', url: `/vehicles/${singleVehicleId}` }
  }
  if (vehicleIds.length > 0 && availableTools.includes('update_vehicle_filters')) {
    const filters: FilterState = { ids: vehicleIds }
    return highlightBest && vehicleIds.length > 1
      ? { type: 'update_vehicle_filters', filters, highlight_vehicle_id: vehicleIds[0] }
      : { type: 'update_vehicle_filters', filters }
  }
  return null
}

// ---- Offer follow-up suggestions ------------------------------------------

const catalogOffers = () =>
  getCatalogVehicles()
    .filter((vehicle) => vehicle.category !== 'Future Vehicles')
    .flatMap((vehicle) => (vehicle.offers ?? []).map((offer) => ({ ...offer, vehicleId: vehicle.id, model: vehicle.model })))

/** Chips that are true for today's offers, e.g. only suggest "0% APR" if such an offer exists. */
const lineupOfferPrompts = (offers: ReturnType<typeof catalogOffers>) => {
  const prompts: string[] = []
  const zeroApr = offers.filter((offer) => offer.offerType === 'finance' && offer.apr === 0)
  if (zeroApr.length > 0) {
    const commonTerm = zeroApr.map((offer) => offer.termMonths).find((term) => term !== null)
    prompts.push(commonTerm ? `Show me cars with 0% APR for ${commonTerm} months` : 'Show me cars with 0% APR financing')
  }
  if (offers.some((offer) => offer.offerType === 'cash' && offer.amount !== null)) {
    prompts.push('Show me cars with the biggest savings')
  }
  const leasePayments = offers.map((offer) => (offer.offerType === 'lease' ? offer.monthlyPayment : null)).filter((p): p is number => p !== null)
  if (leasePayments.length > 0) {
    const threshold = Math.ceil((Math.min(...leasePayments) + 1) / 50) * 50
    prompts.push(`Show me lease deals under $${threshold}/mo`)
  }
  return prompts
}

/** Lineup-wide offer prompts for chips when the user has not asked about offers yet. */
export const buildLineupOfferSuggestion = () => lineupOfferPrompts(catalogOffers())[0]

/** Follow-up chips after an offer answer, grounded in the retrieved and current offers. */
export const buildOfferSuggestions = (hits: OfferSearchHit[], query: OfferQuery, singleVehicleId?: string) => {
  const suggestions: string[] = []
  const ranked = bestPerVehicle(hits)
  const offers = catalogOffers()

  if (singleVehicleId) {
    const model = getCatalogVehicle(singleVehicleId)?.model ?? hits[0]?.model
    const own = offers.filter((offer) => offer.vehicleId === singleVehicleId)
    if (model && query.offerType !== 'lease' && own.some((offer) => offer.offerType === 'lease')) {
      suggestions.push(`Any lease deals on the ${model}?`)
    }
    if (model && query.offerType !== 'finance' && own.some((offer) => offer.offerType === 'finance')) {
      suggestions.push(`What financing offers does the ${model} have?`)
    }
  } else if (ranked[0] && query.rank) {
    suggestions.push(`Show me all offers on the ${ranked[0].model}`)
  }

  for (const prompt of lineupOfferPrompts(offers)) {
    const isSameAsAsked =
      (query.rank === 'max_savings' && /biggest savings/.test(prompt)) ||
      (query.offerType === 'finance' && query.aprMax === 0 && /0% APR/.test(prompt)) ||
      (query.offerType === 'lease' && query.monthlyMax !== undefined && /lease deals under/.test(prompt))
    if (!isSameAsAsked) suggestions.push(prompt)
  }

  if (ranked.length >= 2) {
    suggestions.push(`Compare ${ranked[0].model} and ${ranked[1].model}`)
  }

  return [...new Set(suggestions)].slice(0, 5)
}
