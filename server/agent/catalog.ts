import { vehicles, type Vehicle, type VehicleCategory } from '../../src/data/hyundaiData.ts'
import type { FilterState } from '../../shared/agent.js'

const categoryRoutes: Record<VehicleCategory, string> = {
  SUVs: '/us/en/suvs',
  'Hybrid and EV': '/us/en/hybrid-and-ev',
  Sedans: '/us/en/sedans',
  Performance: '/us/en/performance',
  'Future Vehicles': '/us/en/future-vehicles',
}

export const validRoutes = new Set<string>([
  '/us/en',
  '/us/en/suvs',
  '/us/en/hybrid-and-ev',
  '/us/en/sedans',
  '/us/en/performance',
  '/us/en/future-vehicles',
  '/us/en/vehicles',
  ...vehicles.map((vehicle) => `/vehicles/${vehicle.id}`),
])

export const vehicleIds = new Set(vehicles.map((vehicle) => vehicle.id))

export const getRouteForCategory = (category: VehicleCategory) => categoryRoutes[category]

export const getVehicleById = (vehicleId: string) => vehicles.find((vehicle) => vehicle.id === vehicleId) ?? null

export const filterLocalVehicles = (filters: FilterState) =>
  vehicles.filter((vehicle) => {
    if (filters.body_style) {
      const matchesCollection = vehicle.collections.includes(filters.body_style as VehicleCategory)
      if (!matchesCollection) {
        return false
      }
    }

    if (filters.fuel && !vehicle.powertrain.toLowerCase().includes(filters.fuel.toLowerCase())) {
      return false
    }

    if (filters.price_max !== undefined && vehicle.msrp > filters.price_max) {
      return false
    }

    if (filters.ids && filters.ids.length > 0 && !filters.ids.includes(vehicle.id)) {
      return false
    }

    return true
  })

const normalizeForMatching = (value: string) =>
  value
    .toLowerCase()
    .replace(/plugin/g, 'plug in')
    .replace(/plug-in/g, 'plug in')
    .replace(/[&/()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const familyAliasForModel = (model: string) =>
  normalizeForMatching(model)
    .replace(/\bplug in hybrid\b/g, '')
    .replace(/\bhybrid\b/g, '')
    .replace(/\bn\b/g, '')
    .replace(/\bev\b/g, '')
    .replace(/\bhev\b/g, '')
    .replace(/\bphev\b/g, '')
    .replace(/\bawd\b/g, '')
    .replace(/\bfwd\b/g, '')
    .replace(/\band\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const isDefaultFamilyVariant = (vehicle: Vehicle) => familyAliasForModel(vehicle.model) === normalizeForMatching(vehicle.model)

const overlapsExistingRange = (ranges: Array<{ start: number; end: number }>, start: number, end: number) =>
  ranges.some((range) => start < range.end && end > range.start)

export const findVehicleMatchesInPrompt = (prompt: string) => {
  const normalizedPrompt = normalizeForMatching(prompt)

  const familyDefaults = new Map<string, Vehicle>()
  for (const vehicle of vehicles) {
    const familyAlias = familyAliasForModel(vehicle.model)
    if (!familyDefaults.has(familyAlias) || isDefaultFamilyVariant(vehicle)) {
      familyDefaults.set(familyAlias, vehicle)
    }
  }

  const matches: Array<{
    index: number
    matchLength: number
    vehicle: Vehicle
    priority: 0 | 1
  }> = []

  for (const vehicle of vehicles) {
    const fullModel = normalizeForMatching(vehicle.model)
    const fullIndex = normalizedPrompt.indexOf(fullModel)
    if (fullIndex >= 0) {
      matches.push({ index: fullIndex, matchLength: fullModel.length, vehicle, priority: 0 })
    }
  }

  for (const [familyAlias, vehicle] of familyDefaults.entries()) {
    if (!familyAlias) {
      continue
    }

    const aliasIndex = normalizedPrompt.indexOf(familyAlias)
    if (aliasIndex >= 0) {
      matches.push({ index: aliasIndex, matchLength: familyAlias.length, vehicle, priority: 1 })
    }
  }

  const seenVehicleIds = new Set<string>()
  const occupiedRanges: Array<{ start: number; end: number }> = []
  return matches
    .sort((left, right) => left.index - right.index || left.priority - right.priority || right.matchLength - left.matchLength)
    .filter((match) => {
      if (seenVehicleIds.has(match.vehicle.id)) {
        return false
      }

      const start = match.index
      const end = match.index + match.matchLength
      if (overlapsExistingRange(occupiedRanges, start, end)) {
        return false
      }

      seenVehicleIds.add(match.vehicle.id)
      occupiedRanges.push({ start, end })
      return true
    })
    .map((match) => match.vehicle)
}

export const detectCategory = (prompt: string): VehicleCategory | undefined => {
  const normalized = prompt.toLowerCase()
  if (normalized.includes('suv')) {
    return 'SUVs'
  }
  if (normalized.includes('sedan')) {
    return 'Sedans'
  }
  if (normalized.includes('performance')) {
    return 'Performance'
  }
  if (normalized.includes('future')) {
    return 'Future Vehicles'
  }
  if (normalized.includes('hybrid and ev') || normalized.includes('electrified')) {
    return 'Hybrid and EV'
  }
  return undefined
}

export const detectFuel = (prompt: string): FilterState['fuel'] | undefined => {
  const normalized = prompt.toLowerCase()
  if (normalized.includes('electric') || normalized.includes('ev')) {
    return 'Electric'
  }
  if (normalized.includes('hybrid')) {
    return 'Hybrid'
  }
  if (normalized.includes('gas')) {
    return 'Gas'
  }
  return undefined
}

export const detectPriceMax = (prompt: string) => {
  const matched = /under\s*\$?\s*([\d,]+)\s*([kK]?)/i.exec(prompt) ?? /below\s*\$?\s*([\d,]+)\s*([kK]?)/i.exec(prompt)
  if (!matched) {
    return undefined
  }

  const baseValue = Number(matched[1].replaceAll(',', ''))
  return matched[2]?.toLowerCase() === 'k' ? baseValue * 1000 : baseValue
}

export const detectSortOption = (prompt: string) => {
  const normalized = prompt.toLowerCase()
  if (normalized.includes('lowest price') || normalized.includes('cheapest') || normalized.includes('price low')) {
    return 'price-asc'
  }
  if (normalized.includes('highest price') || normalized.includes('expensive') || normalized.includes('price high')) {
    return 'price-desc'
  }
  if (normalized.includes('alphabetical') || normalized.includes('name')) {
    return 'name'
  }
  return undefined
}

export const isSubjectivePrompt = (prompt: string) =>
  /best|good for|family|road trip|comfortable|spacious|fun/i.test(prompt)

export const requiresComparison = (prompt: string) => /compare|vs\.?|versus/i.test(prompt)

export const mapVehiclesToIds = (matches: Vehicle[]) => matches.map((vehicle) => vehicle.id)
