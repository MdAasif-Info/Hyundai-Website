import type { Vehicle, VehicleCategory } from '../../src/data/hyundaiData.ts'
import type { VehicleSpecKey } from '../../shared/vehicleSpecs.js'
import type { AgentTurnInputSource, FilterState, UIState } from '../../shared/agent.js'
import {
  buildDefaultPerformanceSpecResponse,
  buildHighlightedVehicleSpecResponse,
  detectVehicleSpecKeys,
  getVisibleVehicleSpecRows,
  vehicleSpecRows,
} from '../../src/lib/vehicleSpecs.js'
import {
  detectCategory,
  detectFuel,
  detectPriceMax,
  findVehicleMatchesInPrompt,
  getRouteForCategory,
  requiresComparison,
} from './catalog.js'

type ParsedPromptConstraints = {
  category: ReturnType<typeof detectCategory>
  fuel: ReturnType<typeof detectFuel>
  priceMax: number | undefined
}

type ExactVehiclePromptAnalysis = {
  constraints: ParsedPromptConstraints
  vehicleMatches: ReturnType<typeof findVehicleMatchesInPrompt>
  singleVehicleMatch: ReturnType<typeof findVehicleMatchesInPrompt>[number] | null
  hasAdditionalConstraint: boolean
  constrainedFilters: FilterState | null
  futureVehiclesRoute: string | null
  shouldNavigateToDetail: boolean
}

const parsePromptConstraints = (prompt: string, inputSource?: AgentTurnInputSource): ParsedPromptConstraints => {
  const category =
    inputSource?.type === 'category_button'
      ? (inputSource.category as ReturnType<typeof detectCategory>)
      : detectCategory(prompt)

  return {
    category,
    fuel: inputSource?.type === 'category_button' ? undefined : detectFuel(prompt),
    priceMax: detectPriceMax(prompt),
  }
}

const isVehicleDetailNavigationPrompt = (prompt: string) =>
  /\b(show|open|view|explore|browse|go to|take me to)\b/i.test(prompt)

export const hasAdditionalVehicleConstraint = (
  constraints: ParsedPromptConstraints,
  vehicle: { model: string; category: string },
) => {
  if (constraints.priceMax !== undefined) {
    return true
  }

  if (constraints.category && constraints.category !== vehicle.category) {
    return true
  }

  if (constraints.fuel) {
    const normalizedModel = vehicle.model.toLowerCase()
    if (!normalizedModel.includes(constraints.fuel.toLowerCase())) {
      return true
    }
  }

  return false
}

export const analyzeExactVehiclePrompt = (
  prompt: string,
  inputSource?: AgentTurnInputSource,
): ExactVehiclePromptAnalysis => {
  const constraints = parsePromptConstraints(prompt, inputSource)
  const vehicleMatches = findVehicleMatchesInPrompt(prompt)
  const singleVehicleMatch = vehicleMatches.length === 1 ? vehicleMatches[0] : null
  const hasAdditionalConstraint = singleVehicleMatch
    ? hasAdditionalVehicleConstraint(constraints, singleVehicleMatch)
    : false

  const constrainedFilters: FilterState | null = singleVehicleMatch && hasAdditionalConstraint
    ? {
        ...(constraints.category ? { body_style: constraints.category } : {}),
        ...(constraints.fuel ? { fuel: constraints.fuel } : {}),
        ...(constraints.priceMax !== undefined ? { price_max: constraints.priceMax } : {}),
        ids: [singleVehicleMatch.id],
      }
    : null

  const futureVehiclesRoute = singleVehicleMatch?.category === 'Future Vehicles'
    ? getRouteForCategory('Future Vehicles' as VehicleCategory)
    : null

  return {
    constraints,
    vehicleMatches,
    singleVehicleMatch,
    hasAdditionalConstraint,
    constrainedFilters,
    futureVehiclesRoute,
    shouldNavigateToDetail:
      singleVehicleMatch !== null &&
      singleVehicleMatch.category !== 'Future Vehicles' &&
      !hasAdditionalConstraint,
  }
}

export const resolveComparisonVehicleMatches = (prompt: string) => {
  const vehicleMatches = findVehicleMatchesInPrompt(prompt)
  if (!requiresComparison(prompt) || vehicleMatches.length < 2) {
    return null
  }

  return vehicleMatches.slice(0, 2)
}

const PERFORMANCE_SPEC_KEYS: VehicleSpecKey[] = ['engineDescription', 'horsepower', 'torque', 'electricMotorOutput', 'drivetrain']
const performanceFocusPattern = /\bperformance\b|\bpower(?:ful)?\b|\bfaster\b|\bquicker\b|\bacceleration\b|\bsportier\b/i
const comparisonFollowUpPattern = /\b(compare|comparison|difference|differ|better|best|more|which one|what about|how about|highlight|show)\b/i

/** Spec rows a comparison prompt asks about ("compare their drivetrain", "which has more power"). */
export const detectComparisonFocusSpecs = (prompt: string): VehicleSpecKey[] => {
  const keys = new Set(detectVehicleSpecKeys(prompt))
  if (performanceFocusPattern.test(prompt)) {
    PERFORMANCE_SPEC_KEYS.forEach((key) => keys.add(key))
  }
  return vehicleSpecRows.map((row) => row.key).filter((key) => keys.has(key))
}

export type ComparisonRequest = { vehicles: Vehicle[]; highlightedSpecs: VehicleSpecKey[]; isFollowUp: boolean }

/**
 * A comparison the comparison view should open, with the rows the user asked about:
 * - "compare TUCSON and SANTA FE drivetrain" (2–3 named models), or
 * - a follow-up such as "which one has more power?" while a comparison is already open.
 */
export const resolveComparisonRequest = (
  prompt: string,
  uiState?: Pick<UIState, 'open_modal' | 'comparison_vehicle_ids'>,
  findVehicle?: (id: string) => Vehicle | null,
): ComparisonRequest | null => {
  const namedVehicles = findVehicleMatchesInPrompt(prompt)
  const focus = detectComparisonFocusSpecs(prompt)

  if (requiresComparison(prompt) && namedVehicles.length >= 2) {
    const vehicles = namedVehicles.slice(0, 3)
    return { vehicles, highlightedSpecs: getVisibleVehicleSpecRows(vehicles, focus).map((row) => row.key), isFollowUp: false }
  }

  const comparisonIsOpen = uiState?.open_modal === 'comparison' && uiState.comparison_vehicle_ids.length >= 2
  if (comparisonIsOpen && findVehicle && namedVehicles.length === 0 && focus.length > 0 && comparisonFollowUpPattern.test(prompt)) {
    const vehicles = uiState.comparison_vehicle_ids
      .map(findVehicle)
      .filter((vehicle): vehicle is Vehicle => Boolean(vehicle))
      .slice(0, 3)
    const highlightedSpecs = getVisibleVehicleSpecRows(vehicles, focus).map((row) => row.key)
    if (vehicles.length >= 2 && highlightedSpecs.length > 0) {
      return { vehicles, highlightedSpecs, isFollowUp: true }
    }
  }

  return null
}

const joinNames = (names: string[]) =>
  names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`

const firstNumber = (value: string | number | undefined | null) => {
  if (typeof value === 'number') return value
  const match = (value ?? '').replace(/,/g, '').match(/\d+(?:\.\d+)?/)
  return match ? Number(match[0]) : null
}

const comparisonMetrics: Array<{ more: string; most: string; read: (vehicle: Vehicle) => number | null; format: (value: number) => string }> = [
  { more: 'more horsepower', most: 'the most horsepower', read: (vehicle) => firstNumber(vehicle.horsepower), format: (value) => `${value} hp` },
  { more: 'more torque', most: 'the most torque', read: (vehicle) => firstNumber(vehicle.torque), format: (value) => `${value} lb-ft` },
  { more: 'more cargo space', most: 'the most cargo space', read: (vehicle) => firstNumber(vehicle.cargoVolume), format: (value) => `${value} cu ft` },
  { more: 'more seats', most: 'the most seats', read: (vehicle) => firstNumber(vehicle.seating), format: (value) => `${value}` },
]

const hasAwd = (vehicle: Vehicle) => /\bawd\b|all-wheel|htrac/i.test(vehicle.drivetrain ?? '')

/**
 * One-sentence summary of where each compared vehicle leads, e.g.
 * "KONA has more horsepower (190 hp vs 121 hp) and available AWD; VENUE has the lower starting price ($20,850 vs $25,600)."
 * Kept to one paragraph so it can also be read aloud.
 */
export const describeKeyDifferences = (vehicles: Vehicle[]) => {
  const advantages = new Map<string, string[]>(vehicles.map((vehicle) => [vehicle.id, []]))
  const isPair = vehicles.length === 2

  for (const metric of comparisonMetrics) {
    const values = vehicles.map(metric.read)
    if (values.some((value) => value === null)) continue
    const numbers = values as number[]
    const max = Math.max(...numbers)
    if (numbers.filter((value) => value === max).length !== 1) continue
    const leader = numbers.indexOf(max)
    const others = numbers.filter((_, index) => index !== leader)
    advantages.get(vehicles[leader].id)?.push(
      isPair
        ? `${metric.more} (${metric.format(max)} vs ${metric.format(others[0])})`
        : `${metric.most} (${metric.format(max)})`,
    )
  }

  const prices = vehicles.map((vehicle) => vehicle.msrp).filter((price) => price > 0)
  if (prices.length === vehicles.length) {
    const min = Math.min(...prices)
    if (prices.filter((price) => price === min).length === 1) {
      const cheapest = prices.indexOf(min)
      const other = prices.find((_, index) => index !== cheapest) ?? min
      advantages.get(vehicles[cheapest].id)?.push(
        isPair
          ? `the lower starting price ($${min.toLocaleString()} vs $${other.toLocaleString()})`
          : `the lowest starting price ($${min.toLocaleString()})`,
      )
    }
  }

  const awd = vehicles.filter(hasAwd)
  if (awd.length > 0 && awd.length < vehicles.length) {
    awd.forEach((vehicle) => advantages.get(vehicle.id)?.push('available AWD'))
  }

  const parts = vehicles
    .map((vehicle) => {
      const phrases = (advantages.get(vehicle.id) ?? []).slice(0, 3)
      return phrases.length > 0 ? `${vehicle.model} has ${joinNames(phrases)}` : ''
    })
    .filter(Boolean)
  return parts.length > 0 ? `Key differences: ${parts.join('; ')}.` : ''
}

export const buildComparisonResponse = ({ vehicles, highlightedSpecs }: ComparisonRequest) => {
  const names = joinNames(vehicles.map((vehicle) => vehicle.model))
  const rows = getVisibleVehicleSpecRows(vehicles, highlightedSpecs)
  if (rows.length === 0) {
    return [`Opening a comparison for ${names}.`, describeKeyDifferences(vehicles)].filter(Boolean).join(' ')
  }

  const sections = rows.map((row) =>
    [`- ${row.label}:`, ...vehicles.map((vehicle) => `  ${vehicle.model}: ${row.getValue(vehicle)}`)].join('\n'),
  )
  return [
    `Comparing ${names} with ${joinNames(rows.map((row) => row.label.toLowerCase()))} highlighted.`,
    '',
    ...sections,
  ].join('\n')
}

export const buildConstrainedVehicleResponse = (vehicle: { year: number; model: string }, filters: FilterState) => {
  const phrases: string[] = []
  if (filters.body_style) {
    phrases.push(filters.body_style)
  }
  if (filters.price_max !== undefined) {
    phrases.push(`under $${filters.price_max.toLocaleString()}`)
  }
  if (filters.fuel) {
    phrases.push(filters.fuel.toLowerCase())
  }

  if (phrases.length === 0) {
    return `Showing results for ${vehicle.year} ${vehicle.model}.`
  }

  return `Showing results for ${vehicle.year} ${vehicle.model} ${phrases.join(' ')}.`
}

export const buildVehicleDetailResponse = (vehicle: Pick<Vehicle, 'year' | 'model' | 'msrp' | 'powertrain' | 'mpg' | 'seating'>) => {
  const details = [`starting at $${vehicle.msrp.toLocaleString()}`, vehicle.powertrain]

  if (vehicle.mpg) {
    details.push(vehicle.mpg)
  }

  if (vehicle.seating) {
    details.push(`seats ${vehicle.seating}`)
  }

  return `Opening the ${vehicle.year} ${vehicle.model} — ${details.slice(0, 3).join(', ')}.`
}

export const isVehicleOverviewPrompt = (prompt: string, vehicle: Vehicle | null) =>
  vehicle !== null && /\b(tell me about|what can you tell me about|overview of|about the)\b/i.test(prompt)

export const buildVehicleOverviewResponse = (
  vehicle: Pick<Vehicle, 'year' | 'model' | 'blurb' | 'msrp' | 'mpg' | 'drivetrain' | 'seating'>,
) => {
  const details: string[] = []

  if (vehicle.mpg) {
    details.push(vehicle.mpg)
  }

  if (vehicle.drivetrain) {
    details.push(vehicle.drivetrain)
  }

  if (vehicle.seating) {
    details.push(`seats ${vehicle.seating}`)
  }

  const detailSuffix = details.length > 0 ? ` It offers ${details.slice(0, 2).join(' and ')}.` : ''

  return `The ${vehicle.year} ${vehicle.model} is ${vehicle.blurb} It starts at $${vehicle.msrp.toLocaleString()}.${detailSuffix}`
}

export const isExactVehicleSpecQuestion = (prompt: string, vehicle: Vehicle | null) =>
  vehicle !== null && detectVehicleSpecKeys(prompt).length > 0

export const resolveVehicleSpecQuestion = (prompt: string, vehicleMatches: Vehicle[]) => {
  const highlightedSpecs = detectVehicleSpecKeys(prompt)

  if (highlightedSpecs.length === 0 || vehicleMatches.length === 0) {
    return null
  }

  return {
    matchedVehicles: vehicleMatches.slice(0, 3),
    highlightedSpecs,
  }
}

export const buildVehicleSpecResponse = (
  vehicles: Pick<
    Vehicle,
    | 'year'
    | 'model'
    | 'mpg'
    | 'engineDescription'
    | 'horsepower'
    | 'torque'
    | 'electricMotorOutput'
    | 'towingCapacity'
    | 'drivetrain'
    | 'performanceFeatures'
  > | Array<
    Pick<
      Vehicle,
      | 'year'
      | 'model'
      | 'mpg'
      | 'engineDescription'
      | 'horsepower'
      | 'torque'
      | 'electricMotorOutput'
      | 'towingCapacity'
      | 'drivetrain'
      | 'performanceFeatures'
    >
  >,
  highlightedSpecs?: VehicleSpecKey[],
) => {
  const vehicleList = Array.isArray(vehicles) ? vehicles : [vehicles]

  if (highlightedSpecs && highlightedSpecs.length > 0) {
    return buildHighlightedVehicleSpecResponse(vehicleList as Vehicle[], highlightedSpecs)
  }

  return buildDefaultPerformanceSpecResponse(vehicleList[0] as Vehicle)
}