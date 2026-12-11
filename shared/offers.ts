/**
 * Offer formatting and ranking shared by the React app and the chatbot planner.
 * Uses a structural type so it works with both VehicleOffer and offer search hits.
 */
export type OfferLike = {
  offerType: 'lease' | 'finance' | 'cash' | 'special_program'
  title: string
  variant: string | null
  amount: number | null
  apr: number | null
  termMonths: number | null
  monthlyPayment: number | null
  dueAtSigning: number | null
  validTo: string | null
}

export const offerTypeLabels: Record<OfferLike['offerType'], string> = {
  finance: 'Finance',
  lease: 'Lease',
  cash: 'Savings',
  special_program: 'Special program',
}

const typeOrder: Record<OfferLike['offerType'], number> = { finance: 0, cash: 1, lease: 2, special_program: 3 }

export const formatUsd = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`

/** "2027-01-04" -> "Jan 4, 2027" (UTC, so the date never shifts by time zone). */
export const formatOfferDate = (iso: string | null) => {
  if (!iso) return null
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

/** One-line description, e.g. "0% APR for 60 months" or "$359/mo lease for 36 months, $0 due at signing". */
export const describeOffer = (offer: OfferLike) => {
  if (offer.offerType === 'finance' && offer.apr !== null) {
    return `${offer.apr}% APR for ${offer.termMonths ?? '?'} months`
  }
  if (offer.offerType === 'lease' && offer.monthlyPayment !== null) {
    const signing = offer.dueAtSigning !== null ? `, ${formatUsd(offer.dueAtSigning)} due at signing` : ''
    return `${formatUsd(offer.monthlyPayment)}/mo lease for ${offer.termMonths ?? '?'} months${signing}`
  }
  if (offer.offerType === 'cash' && offer.amount !== null) {
    return `Up to ${formatUsd(offer.amount)} in savings`
  }
  return offer.title
}

/** Short badge text for vehicle cards. */
export const offerBadgeLabel = (offer: OfferLike) => {
  if (offer.offerType === 'finance' && offer.apr !== null) return `${offer.apr}% APR for ${offer.termMonths ?? '?'} mo`
  if (offer.offerType === 'lease' && offer.monthlyPayment !== null) return `Lease from ${formatUsd(offer.monthlyPayment)}/mo`
  if (offer.offerType === 'cash' && offer.amount !== null) return `Up to ${formatUsd(offer.amount)} savings`
  return offer.title
}

const compareWithinType = (left: OfferLike, right: OfferLike) => {
  if (left.offerType === 'finance') return (left.apr ?? Infinity) - (right.apr ?? Infinity) || (right.termMonths ?? 0) - (left.termMonths ?? 0)
  if (left.offerType === 'lease') return (left.monthlyPayment ?? Infinity) - (right.monthlyPayment ?? Infinity)
  return (right.amount ?? 0) - (left.amount ?? 0)
}

/** Best-first: finance (lowest APR), then cash (largest), then lease (lowest payment), then programs. */
export const sortOffers = <T extends OfferLike>(offers: T[]) =>
  [...offers].sort((left, right) => typeOrder[left.offerType] - typeOrder[right.offerType] || compareWithinType(left, right))

/** APRs at or below this are promoted as the headline; higher rates are not much of a "deal". */
const ATTRACTIVE_APR = 2.9

/** The single most attractive offer, used for card badges and the carousel offer slide. */
export const headlineOffer = <T extends OfferLike>(offers: T[] | undefined) => {
  const sorted = sortOffers(offers ?? [])
  const finance = sorted.find((offer) => offer.offerType === 'finance' && offer.apr !== null)
  if (finance && (finance.apr ?? Infinity) <= ATTRACTIVE_APR) return finance
  return (
    sorted.find((offer) => offer.offerType === 'cash' && offer.amount !== null) ??
    sorted.find((offer) => offer.offerType === 'lease' && offer.monthlyPayment !== null) ??
    sorted[0] ??
    null
  )
}
