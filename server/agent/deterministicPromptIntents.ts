import type { Vehicle, VehicleCategory } from '../../src/data/hyundaiData.ts'
import type { VehicleSpecKey } from '../../shared/vehicleSpecs.js'
import type { AgentTurnInputSource, FilterState } from '../../shared/agent.js'
import {
  buildDefaultPerformanceSpecResponse,
  buildHighlightedVehicleSpecResponse,
  detectVehicleSpecKeys,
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