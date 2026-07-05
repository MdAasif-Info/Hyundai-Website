import type { Vehicle, VehicleCategory } from '../../src/data/hyundaiData.ts'
import type { AgentTurnInputSource, FilterState } from '../../shared/agent.js'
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