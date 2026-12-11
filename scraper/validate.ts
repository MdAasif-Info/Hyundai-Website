import { scraperConfig } from './config.ts'
import type { HeroSlideRecord, OfferRecord, VehicleRecord } from './types.ts'

/**
 * Record-level sanity checks. Invalid records are dropped (and counted as failed);
 * if too many are invalid the whole run is treated as "clearly invalid data".
 */

export type ValidationIssue = { id: string; reason: string }

const isHttpsUrl = (value: string | undefined | null) => {
  try {
    return new URL(value ?? '').protocol === 'https:'
  } catch {
    return false
  }
}

export const validateVehicle = (record: VehicleRecord): string | null => {
  const { vehicle } = record
  const { minPrice, maxPrice } = scraperConfig.safety
  const thisYear = new Date().getFullYear()
  const isUpcoming = vehicle.category === 'Future Vehicles'

  if (!record.id || !/^[a-z0-9-]+$/.test(record.id)) return 'invalid id'
  if (!vehicle.model?.trim()) return 'missing model'
  if (!Number.isInteger(vehicle.year) || vehicle.year < thisYear - 3 || vehicle.year > thisYear + 3) return `implausible year ${vehicle.year}`
  if (!isHttpsUrl(record.sourceUrl)) return 'invalid source URL'
  if (vehicle.sourceImageUrl && !isHttpsUrl(vehicle.sourceImageUrl)) return 'invalid image URL'
  if (!isUpcoming) {
    if (vehicle.msrp < minPrice || vehicle.msrp > maxPrice) return `implausible MSRP ${vehicle.msrp}`
    if (vehicle.shownPrice < vehicle.msrp) return 'shown price below MSRP'
    if (!vehicle.trims?.length) return 'no trims'
    if (vehicle.trims.some((trim) => trim.msrp < minPrice || trim.msrp > maxPrice)) return 'implausible trim price'
  }
  return null
}

export const validateOffer = (record: OfferRecord): string | null => {
  if (!record.id || !record.title.trim() || !record.model.trim()) return 'missing id/title/model'
  if (!isHttpsUrl(record.sourceUrl)) return 'invalid source URL'
  if (record.validFrom && record.validTo && record.validTo < record.validFrom) return 'valid_to before valid_from'
  for (const [name, value] of Object.entries({ amount: record.amount, monthlyPayment: record.monthlyPayment, dueAtSigning: record.dueAtSigning })) {
    if (value != null && (value < 0 || value > 100_000)) return `implausible ${name} ${value}`
  }
  if (record.apr != null && (record.apr < 0 || record.apr > 30)) return `implausible APR ${record.apr}`
  if (record.termMonths != null && (record.termMonths < 1 || record.termMonths > 96)) return `implausible term ${record.termMonths}`
  return null
}

export const validateHeroSlide = (record: HeroSlideRecord): string | null => {
  if (!isHttpsUrl(record.desktopImageUrl)) return 'invalid desktop image URL'
  if (record.mobileImageUrl && !isHttpsUrl(record.mobileImageUrl)) return 'invalid mobile image URL'
  if (record.ctaHref && !isHttpsUrl(record.ctaHref)) return 'invalid CTA URL'
  if (!record.headline && !record.eyebrow && !record.subhead && record.offers.length === 0 && !record.ctaHref) return 'no content'
  return null
}

export const partitionValid = <T extends { id: string }>(records: T[], validate: (record: T) => string | null) => {
  const valid: T[] = []
  const issues: ValidationIssue[] = []
  for (const record of records) {
    const reason = validate(record)
    if (reason) issues.push({ id: record.id, reason })
    else valid.push(record)
  }
  return { valid, issues }
}

export type GateInput = {
  productionVehicles: number
  invalidVehicles: number
  totalVehicles: number
  modelRequests: number
  failedModelRequests: number
}

/** Pre-database gate. Returns a reason to abort, or null when it is safe to continue. */
export const checkScrapeGate = (input: GateInput): string | null => {
  const { safety } = scraperConfig
  if (input.totalVehicles === 0) return 'scrape returned zero vehicles'
  if (input.productionVehicles < safety.minVehicles) {
    return `only ${input.productionVehicles} valid production vehicles (minimum ${safety.minVehicles})`
  }
  if (input.invalidVehicles / input.totalVehicles > 0.2) {
    return `${input.invalidVehicles}/${input.totalVehicles} vehicle records failed validation`
  }
  if (input.modelRequests > 0 && input.failedModelRequests / input.modelRequests > safety.maxFailedModelRatio) {
    return `${input.failedModelRequests}/${input.modelRequests} model option requests failed`
  }
  return null
}

/** Post-diff gate: refuse to deactivate a large share of the live catalog in one run. */
export const checkDeactivationGate = (label: string, activeCount: number, deactivateCount: number, maxRatio: number) =>
  activeCount > 0 && deactivateCount / activeCount > maxRatio
    ? `${label}: run would deactivate ${deactivateCount}/${activeCount} active rows (limit ${Math.round(maxRatio * 100)}%)`
    : null

/**
 * Offers legitimately all change at month boundaries (new incentive numbers), so
 * instead of limiting deactivations we refuse runs where the new set is far
 * smaller than the current one.
 */
export const checkShrinkGate = (label: string, activeCount: number, incomingCount: number, minIncoming: number, maxDropRatio: number) => {
  if (incomingCount < minIncoming) return `${label}: only ${incomingCount} found (minimum ${minIncoming})`
  if (activeCount > 0 && incomingCount < activeCount * (1 - maxDropRatio)) {
    return `${label}: ${incomingCount} found vs ${activeCount} currently active (drop over ${Math.round(maxDropRatio * 100)}%)`
  }
  return null
}
