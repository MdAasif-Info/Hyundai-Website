import type { Vehicle, VehicleCategory } from '../../src/data/hyundaiData.ts'
import { vehicleHasDrivetrain, vehicleHasSeats, type Drivetrain, type FilterState } from '../../shared/agent.js'
import { detectVehicleSpecKeys } from '../../src/lib/vehicleSpecs.js'
import { getCatalogVehicle, getCatalogVehicles, onCatalogChange } from '../catalogStore.js'

type SafetyFeature = NonNullable<Vehicle['safetyFeatures']>[number]

type ResolvedSafetyFeatureQuery = {
  key: 'blind-spot-view-monitor' | 'fca-ped' | 'fca-jt' | 'fca'
  responseName: string
}

const categoryRoutes: Record<VehicleCategory, string> = {
  SUVs: '/us/en/suvs',
  'Hybrid and EV': '/us/en/hybrid-and-ev',
  Sedans: '/us/en/sedans',
  Performance: '/us/en/performance',
  'Future Vehicles': '/us/en/future-vehicles',
}

const staticRoutes = [
  '/us/en',
  '/us/en/suvs',
  '/us/en/hybrid-and-ev',
  '/us/en/sedans',
  '/us/en/performance',
  '/us/en/future-vehicles',
  '/us/en/vehicles',
]

// Kept as Sets (rebuilt in place when the catalog refreshes) so validation can use `.has`.
export const validRoutes = new Set<string>()
export const vehicleIds = new Set<string>()

onCatalogChange((vehicles) => {
  validRoutes.clear()
  vehicleIds.clear()
  for (const route of staticRoutes) validRoutes.add(route)
  for (const vehicle of vehicles) {
    validRoutes.add(`/vehicles/${vehicle.id}`)
    vehicleIds.add(vehicle.id)
  }
})

export const getRouteForCategory = (category: VehicleCategory) => categoryRoutes[category]

export const getVehicleById = (vehicleId: string) => getCatalogVehicle(vehicleId)

export const filterLocalVehicles = (filters: FilterState) =>
  getCatalogVehicles().filter((vehicle) => {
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

    if ((filters.seats_min !== undefined || filters.seats_max !== undefined) && !vehicleHasSeats(vehicle.seating, filters.seats_min, filters.seats_max)) {
      return false
    }

    if (filters.drivetrain && !vehicleHasDrivetrain(vehicle.drivetrain, filters.drivetrain)) {
      return false
    }

    if (filters.feature_query) {
      const resolvedFeatureQuery = resolveSafetyFeatureQuery(filters.feature_query)
      const featureNeedle = normalizeFeatureText(filters.feature_query)
      const hasMatchingFeature = (vehicle.safetyFeatures ?? []).some((feature) =>
        resolvedFeatureQuery
          ? matchesResolvedSafetyFeatureQuery(feature, resolvedFeatureQuery)
          : [feature.slug, feature.name, feature.description].some((field) => normalizeFeatureText(field).includes(featureNeedle)),
      )

      if (!hasMatchingFeature) {
        return false
      }
    }

    return true
  })

const normalizeForMatching = (value: string) =>
  value
    .toLowerCase()
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/plugin/g, 'plug in')
    .replace(/plug-in/g, 'plug in')
    .replace(/[&/()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const normalizeFeatureText = (value: string) =>
  normalizeForMatching(value)
    .replace(/\bblindspot\b/g, 'blind spot')
    .replace(/\bmoniter\b/g, 'monitor')
    .replace(/\bviewmoniter\b/g, 'view monitor')

const classifyForwardCollisionFamily = (feature: SafetyFeature) => {
  const normalizedName = normalizeFeatureText(feature.name)

  if (!normalizedName.includes('forward collision avoidance assist')) {
    return null
  }

  if (normalizedName.includes('direct oncoming')) {
    return 'fca-ped' as const
  }

  if (normalizedName.includes('junction turning') || normalizedName.includes('cyclist') || normalizedName.includes('fca jt')) {
    return 'fca-jt' as const
  }

  if (normalizedName.includes('pedestrian detection') || normalizedName.includes('fca ped')) {
    return 'fca-ped' as const
  }

  return 'fca' as const
}

const resolveSafetyFeatureQuery = (query: string): ResolvedSafetyFeatureQuery | null => {
  const normalizedQuery = normalizeFeatureText(query)

  if (normalizedQuery.includes('blind spot view monitor') || normalizedQuery.includes('bvm')) {
    return {
      key: 'blind-spot-view-monitor',
      responseName: 'Blind-Spot View Monitor (BVM)',
    }
  }

  if (
    normalizedQuery.includes('forward collision avoidance assist') ||
    normalizedQuery.includes('fca ped') ||
    normalizedQuery.includes('fca jt') ||
    normalizedQuery.includes('pedestrian detection')
  ) {
    if (normalizedQuery.includes('fca ped') || normalizedQuery.includes('pedestrian detection')) {
      return {
        key: 'fca-ped',
        responseName: 'Forward Collision-Avoidance Assist with Pedestrian Detection (FCA-Ped)',
      }
    }

    if (normalizedQuery.includes('fca jt') || normalizedQuery.includes('junction turning') || normalizedQuery.includes('cyclist')) {
      return {
        key: 'fca-jt',
        responseName: 'Forward Collision-Avoidance Assist with Pedestrian, Cyclist, and Junction Turning Detection (FCA-JT)',
      }
    }

    return {
      key: 'fca',
      responseName: 'Forward Collision-Avoidance Assist (FCA)',
    }
  }

  return null
}

const matchesResolvedSafetyFeatureQuery = (
  feature: SafetyFeature,
  resolvedFeatureQuery: ResolvedSafetyFeatureQuery,
) => {
  if (resolvedFeatureQuery.key === 'blind-spot-view-monitor') {
    const normalizedName = normalizeFeatureText(feature.name)
    const normalizedSlug = normalizeFeatureText(feature.slug)
    return normalizedName.includes('blind spot view monitor') || normalizedSlug.includes('blind spot view monitor')
  }

  const forwardCollisionFamily = classifyForwardCollisionFamily(feature)
  if (!forwardCollisionFamily) {
    return false
  }

  if (resolvedFeatureQuery.key === 'fca') {
    return true
  }

  if (resolvedFeatureQuery.key === 'fca-jt') {
    return forwardCollisionFamily === 'fca-jt'
  }

  if (resolvedFeatureQuery.key === 'fca-ped') {
    return forwardCollisionFamily === 'fca-ped'
  }

  return false
}

const featureStopWords = new Set([
  'a',
  'an',
  'and',
  'are',
  'available',
  'can',
  'car',
  'cars',
  'do',
  'does',
  'feature',
  'features',
  'have',
  'has',
  'hyundai',
  'is',
  'list',
  'model',
  'models',
  'provide',
  'show',
  'smart',
  'smartsense',
  'sense',
  'tell',
  'that',
  'the',
  'what',
  'which',
  'with',
  'you',
])

const tokenizeFeatureText = (value: string) =>
  normalizeFeatureText(value)
    .split(' ')
    .filter(Boolean)
    .filter((token) => !featureStopWords.has(token))

const extractFeatureAcronym = (value: string) => {
  const match = /\(([A-Z0-9-]+)\)/.exec(value)
  return match ? match[1].toLowerCase() : ''
}

const buildSafetyFeatureEntries = () => {
  const entries = new Map<string, { canonicalName: string; aliases: string[] }>()

  for (const vehicle of getCatalogVehicles()) {
    for (const feature of vehicle.safetyFeatures ?? []) {
      const key = feature.slug || normalizeFeatureText(feature.name)
      const baseName = feature.name.replace(/\s*\([A-Z0-9-]+\)\s*$/, '').trim()
      const slugAlias = feature.slug.replace(/-/g, ' ')
      const acronym = extractFeatureAcronym(feature.name)
      const aliases = [feature.name, baseName, slugAlias, acronym].filter(Boolean)
      const existing = entries.get(key)

      if (existing) {
        existing.aliases.push(...aliases)
      } else {
        entries.set(key, { canonicalName: feature.name, aliases })
      }
    }
  }

  return [...entries.values()].map((entry) => ({
    canonicalName: entry.canonicalName,
    aliases: [...new Set(entry.aliases.map((alias) => normalizeFeatureText(alias)).filter(Boolean))],
  }))
}

const safetyFeatureEntries = buildSafetyFeatureEntries()

export const detectSafetyFeatureQuery = (prompt: string) => {
  const resolvedFeatureQuery = resolveSafetyFeatureQuery(prompt)
  if (resolvedFeatureQuery) {
    return resolvedFeatureQuery.responseName
  }

  const normalizedPrompt = normalizeFeatureText(prompt)
  const promptTokens = new Set(tokenizeFeatureText(prompt))
  let bestMatch: { canonicalName: string; score: number } | null = null

  for (const entry of safetyFeatureEntries) {
    for (const alias of entry.aliases) {
      if (!alias) {
        continue
      }

      const aliasTokens = tokenizeFeatureText(alias)
      if (aliasTokens.length === 0) {
        continue
      }

      const fullAliasMatch = normalizedPrompt.includes(alias)
      const overlap = aliasTokens.filter((token) => promptTokens.has(token)).length
      const requiredOverlap = Math.min(aliasTokens.length, 2)
      if (!fullAliasMatch && overlap < requiredOverlap) {
        continue
      }

      const score = (fullAliasMatch ? 100 : 0) + overlap * 10 + aliasTokens.length
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { canonicalName: entry.canonicalName, score }
      }
    }
  }

  return bestMatch && bestMatch.score >= 20 ? bestMatch.canonicalName : null
}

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
  const vehicles = getCatalogVehicles()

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
    if (isVehicleSpecPrompt(prompt)) {
      return undefined
    }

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

export const isVehicleSpecPrompt = (prompt: string) => detectVehicleSpecKeys(prompt).length > 0

export const detectFuel = (prompt: string): FilterState['fuel'] | undefined => {
  const normalized = prompt.toLowerCase()
  // Word match so "seven", "every" or "level" don't count as "EV".
  if (/\belectric\b|\bevs?\b/.test(normalized)) {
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

const seatWords: Record<string, number> = { two: 2, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 }

export type SeatRange = { min?: number; max?: number }

const SEAT_COUNT = String.raw`(\d|two|four|five|six|seven|eight|nine)\s*\+?\s*[- ]?\s*(?:seater|seats?|seating|passengers?)\b`

const readSeatCount = (value: string) => seatWords[value] ?? Number(value)

/**
 * Seat range from the prompt:
 * "only / exactly / just 5 seats" -> 5..5, "up to / at most 5 seats", "5 seats or fewer" -> ..5,
 * "less than / fewer than / under 7 seats" -> ..6, "at least 7 / 7+ / 7 or more / three rows" -> 7..,
 * plain "7 seater" -> 7.. (more seats also fit), plain "5 seats" -> exactly 5 (5 is the smallest size).
 */
export const detectSeatRange = (prompt: string): SeatRange | undefined => {
  const normalized = prompt.toLowerCase()
  if (/\b(three|3)[- ]?rows?\b|\bthird[- ]row\b/.test(normalized)) {
    return { min: 7 }
  }

  const match = new RegExp(String.raw`\b${SEAT_COUNT}`).exec(normalized)
  if (!match) {
    return undefined
  }
  const seats = readSeatCount(match[1])
  if (!(seats >= 2 && seats <= 9)) {
    return undefined
  }

  const before = normalized.slice(Math.max(0, match.index - 24), match.index)
  const after = normalized.slice(match.index + match[0].length, match.index + match[0].length + 16)

  if (/\b(only|exactly|just)\s*$/.test(before) || /^\s*only\b/.test(after)) {
    return { min: seats, max: seats }
  }
  if (/\b(less|fewer)\s+than\s*$|\bunder\s*$|\bbelow\s*$/.test(before)) {
    return seats > 2 ? { max: seats - 1 } : undefined
  }
  if (/\b(up\s+to|at\s+most|no\s+more\s+than|max(imum)?(\s+of)?)\s*$/.test(before) || /^\s*or\s+(fewer|less)\b/.test(after)) {
    return { max: seats }
  }
  if (/\b(at\s+least|min(imum)?(\s+of)?|more\s+than)\s*$/.test(before) || /\+/.test(match[0]) || /^\s*or\s+more\b/.test(after)) {
    return /\bmore\s+than\s*$/.test(before) ? { min: seats + 1 } : { min: seats }
  }
  return seats <= 5 ? { min: seats, max: seats } : { min: seats }
}

export const detectDrivetrain = (prompt: string): Drivetrain | undefined => {
  const normalized = prompt.toLowerCase()
  if (/\b(awd|4wd|all[- ]wheel[- ]drive|four[- ]wheel[- ]drive|htrac)\b/.test(normalized)) return 'AWD'
  if (/\b(fwd|front[- ]wheel[- ]drive)\b/.test(normalized)) return 'FWD'
  if (/\b(rwd|rear[- ]wheel[- ]drive)\b/.test(normalized)) return 'RWD'
  return undefined
}

export const detectPriceMax = (prompt: string) => {
  // "under 7 seats" is a seat limit, not a $7 budget.
  const notSeats = String.raw`(?!\s*[- ]?\s*(?:seater|seats?|seating|passengers?|rows?)\b)`
  const matched =
    new RegExp(String.raw`under\s*\$?\s*([\d,]+)\s*([kK]?)\b${notSeats}`, 'i').exec(prompt) ??
    new RegExp(String.raw`below\s*\$?\s*([\d,]+)\s*([kK]?)\b${notSeats}`, 'i').exec(prompt)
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
