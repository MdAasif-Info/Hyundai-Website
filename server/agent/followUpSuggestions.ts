import type { Vehicle, VehicleCategory } from '../../src/data/hyundaiData.ts'
import { getCatalogVehicle } from '../catalogStore.js'
import type { FilterState, UIAction } from '../../shared/agent.js'
import { filterLocalVehicles } from './catalog.js'
import { mergeFilters } from '../../src/lib/uiState.js'

type SuggestionContext = {
  category?: string
  vehicles: Vehicle[]
  filters?: FilterState
}

const categoryPriority: VehicleCategory[] = [
  'SUVs',
  'Sedans',
  'Performance',
  'Hybrid and EV',
  'Future Vehicles',
]

const unique = <T>(items: T[]) => [...new Set(items)]

const roundToNearestStep = (value: number, step: number) => Math.round(value / step) * step

const extractThreshold = (vehiclesToUse: Vehicle[]) => {
  const msrps = vehiclesToUse.map((vehicle) => vehicle.msrp).filter((price) => price > 0)
  if (msrps.length === 0) {
    return undefined
  }

  const min = Math.min(...msrps)
  const max = Math.max(...msrps)
  if (min === max) {
    return min
  }

  const midpoint = min + (max - min) / 2
  const rounded = roundToNearestStep(midpoint, 5000)
  return Math.min(max, Math.max(min, rounded))
}

const pickComparisonPair = (vehiclesToUse: Vehicle[]) => {
  if (vehiclesToUse.length < 2) {
    return vehiclesToUse
  }

  const vehiclesByPrice = [...vehiclesToUse].sort((left, right) => left.msrp - right.msrp)
  let bestPair: Vehicle[] = [vehiclesByPrice[0]!, vehiclesByPrice[1]!]
  let bestRelativeGap = Number.POSITIVE_INFINITY

  for (let index = 0; index < vehiclesByPrice.length - 1; index += 1) {
    const current = vehiclesByPrice[index]!
    const next = vehiclesByPrice[index + 1]!
    const relativeGap = Math.abs(next.msrp - current.msrp) / Math.max(Math.min(current.msrp, next.msrp), 1)

    if (relativeGap < bestRelativeGap) {
      bestRelativeGap = relativeGap
      bestPair = [current, next]
    }
  }

  return unique(bestPair)
}

const inferCategory = (category: string | undefined, vehiclesToUse: Vehicle[]) => {
  if (category) {
    return category
  }

  for (const candidate of categoryPriority) {
    if (vehiclesToUse.length > 0 && vehiclesToUse.every((vehicle) => vehicle.collections.includes(candidate))) {
      return candidate
    }
  }

  return vehiclesToUse[0]?.category
}

const buildCategoryLabel = (category: string | undefined) => {
  switch (category) {
    case 'SUVs':
      return 'SUVs'
    case 'Sedans':
      return 'sedans'
    case 'Performance':
      return 'performance models'
    case 'Hybrid and EV':
      return 'electrified vehicles'
    case 'Future Vehicles':
      return 'future vehicles'
    default:
      return 'vehicles'
  }
}

type BuilderFacts = {
  category?: string
  filters?: FilterState
  vehicles: Vehicle[]
  cheapest?: Vehicle
  priciest?: Vehicle
  comparePair: Vehicle[]
  priceThreshold?: number
  hasHybrid: boolean
  hasElectric: boolean
  hasGas: boolean
  hasThreeRow: boolean
  hasPerformanceSedan: boolean
  hybridFeatureVehicle?: Vehicle
  electricFeatureVehicle?: Vehicle
  suggestedSafetyFeatureName?: string
}

const suggestionSafetyFeaturePriority = [
  'blind-spot-view-monitor',
  'forward-collision-avoidance-assist',
  'highway-driving-assist',
  'highway-driving-assist-2',
  'surround-view-monitor',
  'remote-smart-parking-assist',
] as const

const normalizeSuggestionSlug = (value: string) => value.replaceAll('_', '-').toLowerCase()

const normalizeSuggestionFeatureName = (value: string) => value.replace(/\s*\([A-Z0-9\s/-]+\)\s*$/, '').trim()

const pickSuggestionSafetyFeatureName = (vehiclesToUse: Vehicle[]) => {
  const rankedFeatures = vehiclesToUse.flatMap((vehicle) =>
    (vehicle.safetyFeatures ?? []).map((feature) => ({
      name: feature.name,
      slug: normalizeSuggestionSlug(feature.slug),
      availability: feature.availability,
    })),
  )

  for (const prioritySlug of suggestionSafetyFeaturePriority) {
    const match = rankedFeatures.find((feature) => feature.slug.includes(prioritySlug))
    if (match) {
      return normalizeSuggestionFeatureName(match.name)
    }
  }

  const standardFeature = rankedFeatures.find((feature) => feature.availability !== 'optional')
  if (standardFeature) {
    return normalizeSuggestionFeatureName(standardFeature.name)
  }

  return rankedFeatures[0] ? normalizeSuggestionFeatureName(rankedFeatures[0].name) : undefined
}

const getBuilderFacts = ({ category, vehicles: resultVehicles, filters }: SuggestionContext): BuilderFacts => {
  const vehiclesByPrice = [...resultVehicles].sort((left, right) => left.msrp - right.msrp)
  return {
    category: inferCategory(category, resultVehicles),
    filters,
    vehicles: resultVehicles,
    cheapest: vehiclesByPrice[0],
    priciest: vehiclesByPrice.at(-1),
    comparePair: pickComparisonPair(resultVehicles),
    priceThreshold: extractThreshold(resultVehicles),
    hasHybrid: resultVehicles.some((vehicle) => /hybrid/i.test(vehicle.powertrain)),
    hasElectric: resultVehicles.some((vehicle) => /electric|ev/i.test(vehicle.powertrain)),
    hasGas: resultVehicles.some((vehicle) => /gas/i.test(vehicle.powertrain)),
    hasThreeRow: resultVehicles.some((vehicle) => /three-row/i.test(vehicle.powertrain) || /three-row/i.test(vehicle.blurb)),
    hasPerformanceSedan: resultVehicles.some((vehicle) => vehicle.collections.includes('Performance')),
    hybridFeatureVehicle: resultVehicles.find((vehicle) => (vehicle.hybridAdvantages?.length ?? 0) > 0),
    electricFeatureVehicle: resultVehicles.find((vehicle) => (vehicle.electricAdvantages?.length ?? 0) > 0),
    suggestedSafetyFeatureName: pickSuggestionSafetyFeatureName(resultVehicles),
  }
}

const addIf = (items: string[], value: string | undefined) => {
  if (value) {
    items.push(value)
  }
}

const categorySuggestionBuilders: Record<VehicleCategory, Array<(facts: BuilderFacts) => string | undefined>> = {
  SUVs: [
    (facts) =>
      facts.priceThreshold && facts.filters?.price_max === undefined
        ? `Show me SUVs under $${facts.priceThreshold.toLocaleString()}`
        : undefined,
    (facts) =>
      facts.comparePair.length >= 2
        ? `Compare ${facts.comparePair[0]!.model} and ${facts.comparePair[1]!.model}`
        : undefined,
    (facts) => (facts.hasHybrid && facts.filters?.fuel !== 'Hybrid' ? 'Which SUVs are hybrid?' : undefined),
    (facts) => (facts.hasThreeRow ? 'Which SUV has three rows?' : undefined),
    (facts) => (facts.hasElectric && facts.filters?.fuel !== 'Electric' ? 'Show me the electric SUVs' : undefined),
  ],
  Sedans: [
    (facts) =>
      facts.priceThreshold && facts.filters?.price_max === undefined
        ? `Show me sedans under $${facts.priceThreshold.toLocaleString()}`
        : undefined,
    (facts) =>
      facts.comparePair.length >= 2
        ? `Compare ${facts.comparePair[0]!.model} and ${facts.comparePair[1]!.model}`
        : undefined,
    (facts) => (facts.hasHybrid || facts.hasElectric ? 'Show me the electrified sedans' : undefined),
    (facts) => (facts.hasPerformanceSedan ? 'Which sedan is performance-focused?' : undefined),
    (facts) => (facts.cheapest ? `Which sedan is the most affordable?` : undefined),
  ],
  Performance: [
    (facts) =>
      facts.comparePair.length >= 2
        ? `Compare ${facts.comparePair[0]!.model} and ${facts.comparePair[1]!.model}`
        : undefined,
    (facts) => (facts.hasElectric && facts.hasGas ? 'Which performance model is electric?' : undefined),
    (facts) => (facts.cheapest ? 'Show me the lower-priced performance option' : undefined),
    (facts) =>
      facts.priceThreshold && facts.filters?.price_max === undefined
        ? `Show me performance models under $${facts.priceThreshold.toLocaleString()}`
        : undefined,
  ],
  'Hybrid and EV': [
    (facts) => (facts.hasElectric && facts.filters?.fuel !== 'Electric' ? 'Show me only electric models' : undefined),
    (facts) => (facts.hasHybrid && facts.filters?.fuel !== 'Hybrid' ? 'Show me the hybrid options' : undefined),
    (facts) =>
      facts.priceThreshold && facts.filters?.price_max === undefined
        ? `Show me options under $${facts.priceThreshold.toLocaleString()}`
        : undefined,
    (facts) =>
      facts.comparePair.length >= 2
        ? `Compare ${facts.comparePair[0]!.model} and ${facts.comparePair[1]!.model}`
        : undefined,
  ],
  'Future Vehicles': [
    (facts) => (facts.vehicles[0] ? `Tell me more about ${facts.vehicles[0].model}` : undefined),
    () => 'Which future vehicle should I look at first?',
    () => 'Show me the newest future vehicles',
  ],
}

const buildGenericSuggestions = (facts: BuilderFacts) => {
  const suggestions: string[] = []
  addIf(
    suggestions,
    facts.priceThreshold && facts.filters?.price_max === undefined
      ? `Show me ${buildCategoryLabel(facts.category)} under $${facts.priceThreshold.toLocaleString()}`
      : undefined,
  )
  addIf(
    suggestions,
    facts.comparePair.length >= 2
      ? `Compare ${facts.comparePair[0]!.model} and ${facts.comparePair[1]!.model}`
      : undefined,
  )
  addIf(suggestions, facts.cheapest ? 'Which one is the least expensive?' : undefined)
  return suggestions
}

const buildQuestionTopicSuggestions = (facts: BuilderFacts) => {
  const suggestions: string[] = []
  const categoryLabel = buildCategoryLabel(facts.category)

  // Offer chip for a vehicle in the result set that has a current deal (DB catalog only).
  const vehicleWithOffer = facts.vehicles.find((vehicle) => (vehicle.offers?.length ?? 0) > 0)
  addIf(suggestions, vehicleWithOffer ? `Any deals on the ${vehicleWithOffer.model}?` : undefined)

  addIf(
    suggestions,
    facts.suggestedSafetyFeatureName
      ? `Which ${categoryLabel} include ${facts.suggestedSafetyFeatureName}?`
      : undefined,
  )
  addIf(
    suggestions,
    facts.hybridFeatureVehicle && facts.filters?.fuel !== 'Electric'
      ? `What hybrid advantages does ${facts.hybridFeatureVehicle.model} offer?`
      : undefined,
  )
  addIf(
    suggestions,
    facts.electricFeatureVehicle && facts.filters?.fuel !== 'Hybrid'
      ? `What electric advantages does ${facts.electricFeatureVehicle.model} offer?`
      : undefined,
  )

  return unique(suggestions)
}

const buildMixedSuggestions = (simpleSuggestions: string[], topicSuggestions: string[]) => {
  const mixed: string[] = []

  addIf(mixed, simpleSuggestions[0])
  addIf(mixed, simpleSuggestions[1])
  addIf(mixed, topicSuggestions[0])
  addIf(mixed, simpleSuggestions[2])
  addIf(mixed, topicSuggestions[1])

  for (const suggestion of simpleSuggestions.slice(3)) {
    addIf(mixed, suggestion)
  }

  for (const suggestion of topicSuggestions.slice(2)) {
    addIf(mixed, suggestion)
  }

  return unique(mixed).slice(0, 5)
}

export const buildFollowUpSuggestions = (context: SuggestionContext) => {
  if (context.vehicles.length === 0) {
    return ['Show me the available options', 'Compare two vehicles for me']
  }

  const facts = getBuilderFacts(context)
  const category = facts.category as VehicleCategory | undefined
  const suggestions: string[] = []

  if (category) {
    for (const builder of categorySuggestionBuilders[category]) {
      addIf(suggestions, builder(facts))
    }
  }

  for (const genericSuggestion of buildGenericSuggestions(facts)) {
    addIf(suggestions, genericSuggestion)
  }

  return buildMixedSuggestions(unique(suggestions), buildQuestionTopicSuggestions(facts))
}

const vehiclesByIds = (ids: string[]) =>
  ids
    .map((id) => getCatalogVehicle(id))
    .filter((vehicle): vehicle is Vehicle => Boolean(vehicle))

const routeToCategory: Record<string, VehicleCategory | undefined> = {
  '/us/en/suvs': 'SUVs',
  '/us/en/hybrid-and-ev': 'Hybrid and EV',
  '/us/en/sedans': 'Sedans',
  '/us/en/performance': 'Performance',
  '/us/en/future-vehicles': 'Future Vehicles',
}

const mergeFiltersForSuggestions = (current: FilterState, next?: FilterState): FilterState =>
  next ? mergeFilters(current, next) : { ...current }

export const resolveSuggestionContext = ({
  uiAction,
  retrieval,
  currentFilters,
  detectedCategory,
}: {
  uiAction: UIAction | null
  retrieval: { sql_vehicle_ids: string[]; semantic_vehicle_ids: string[] }
  currentFilters: FilterState
  detectedCategory?: string
}) => {
  if (uiAction?.type === 'compare_vehicles') {
    return {
      category: detectedCategory,
      filters: currentFilters,
      vehicles: vehiclesByIds(uiAction.vehicle_ids),
    }
  }

  const resultIds = retrieval.sql_vehicle_ids.length > 0 ? retrieval.sql_vehicle_ids : retrieval.semantic_vehicle_ids
  if (resultIds.length > 0) {
    return {
      category:
        detectedCategory ??
        (uiAction?.type === 'navigate' ? routeToCategory[uiAction.url] : undefined) ??
        (uiAction?.type === 'update_vehicle_filters' ? uiAction.filters.body_style : undefined) ??
        currentFilters.body_style,
      filters:
        uiAction?.type === 'update_vehicle_filters'
          ? mergeFiltersForSuggestions(currentFilters, uiAction.filters)
          : currentFilters,
      vehicles: vehiclesByIds(resultIds),
    }
  }

  const derivedFilters =
    uiAction?.type === 'update_vehicle_filters'
      ? mergeFiltersForSuggestions(currentFilters, uiAction.filters)
      : uiAction?.type === 'navigate'
        ? {
            body_style: routeToCategory[uiAction.url],
          }
        : currentFilters

  return {
    category:
      detectedCategory ??
      (uiAction?.type === 'navigate' ? routeToCategory[uiAction.url] : undefined) ??
      (uiAction?.type === 'update_vehicle_filters' ? uiAction.filters.body_style : undefined) ??
      currentFilters.body_style,
    filters: derivedFilters,
    vehicles: filterLocalVehicles(derivedFilters),
  }
}