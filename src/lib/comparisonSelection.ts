export const COMPARISON_MIN_SELECTION = 2
export const COMPARISON_MAX_SELECTION = 3

export type ComparisonSelectionResult = {
  vehicleIds: string[]
  blocked: boolean
  message: string | null
}

const unique = (items: string[]) => [...new Set(items)]

export const toggleComparisonSelection = (
  currentVehicleIds: string[],
  vehicleId: string,
): ComparisonSelectionResult => {
  const normalizedVehicleIds = unique(currentVehicleIds)

  if (normalizedVehicleIds.includes(vehicleId)) {
    return {
      vehicleIds: normalizedVehicleIds.filter((id) => id !== vehicleId),
      blocked: false,
      message: null,
    }
  }

  if (normalizedVehicleIds.length >= COMPARISON_MAX_SELECTION) {
    return {
      vehicleIds: normalizedVehicleIds,
      blocked: true,
      message: 'You can compare up to 3 vehicles',
    }
  }

  return {
    vehicleIds: [...normalizedVehicleIds, vehicleId],
    blocked: false,
    message: null,
  }
}

export const canOpenComparison = (vehicleIds: string[]) => unique(vehicleIds).length >= COMPARISON_MIN_SELECTION