import { filterLocalVehicles, validRoutes, vehicleIds } from './catalog.js'
import { getAvailableTools } from './registry.js'
import type { AgentValidation, UIAction, UIState } from '../../shared/agent.js'

const allowedFuelValues = new Set(['Gas', 'Hybrid', 'Electric'])
const allowedBodyStyles = new Set(['SUVs', 'Hybrid and EV', 'Sedans', 'Performance', 'Future Vehicles'])

const buildPassedValidation = (): AgentValidation => ({
  status: 'passed',
  retries: 0,
  errors: [],
})

const validateNavigate = (uiAction: Extract<UIAction, { type: 'navigate' }>, errors: string[]) => {
  if (!validRoutes.has(uiAction.url)) {
    errors.push(`Route ${uiAction.url} does not exist.`)
  }
}

const allowedDrivetrains = new Set(['AWD', 'FWD', 'RWD'])

const validateFilterAction = (uiAction: Extract<UIAction, { type: 'update_vehicle_filters' }>, errors: string[]) => {
  const seatBounds = [uiAction.filters.seats_min, uiAction.filters.seats_max].filter((value): value is number => value !== undefined)
  if (seatBounds.some((value) => !Number.isInteger(value) || value < 2 || value > 9)) {
    errors.push('Seat filters must be whole numbers between 2 and 9.')
  }
  if (
    uiAction.filters.seats_min !== undefined &&
    uiAction.filters.seats_max !== undefined &&
    uiAction.filters.seats_min > uiAction.filters.seats_max
  ) {
    errors.push('seats_min cannot be greater than seats_max.')
  }
  if (uiAction.filters.drivetrain && !allowedDrivetrains.has(uiAction.filters.drivetrain)) {
    errors.push(`Drivetrain filter ${uiAction.filters.drivetrain} is not allowed.`)
  }
  if (uiAction.filters.fuel && !allowedFuelValues.has(uiAction.filters.fuel)) {
    errors.push(`Fuel filter ${uiAction.filters.fuel} is not allowed.`)
  }
  if (uiAction.filters.body_style && !allowedBodyStyles.has(uiAction.filters.body_style)) {
    errors.push(`Body style ${uiAction.filters.body_style} is not allowed.`)
  }
  if (uiAction.filters.price_max !== undefined && uiAction.filters.price_max <= 0) {
    errors.push('price_max must be greater than zero.')
  }
  if (uiAction.filters.ids) {
    const invalidIds = uiAction.filters.ids.filter((vehicleId) => !vehicleIds.has(vehicleId))
    if (invalidIds.length > 0) {
      errors.push(`Unknown vehicle ids: ${invalidIds.join(', ')}`)
    }
  }
  if (uiAction.highlight_vehicle_id && !vehicleIds.has(uiAction.highlight_vehicle_id)) {
    errors.push(`Vehicle ${uiAction.highlight_vehicle_id} does not exist.`)
  }
}

const validateCompare = (uiAction: Extract<UIAction, { type: 'compare_vehicles' }>, errors: string[]) => {
  if (uiAction.vehicle_ids.length < 2) {
    errors.push('compare_vehicles requires at least two vehicles.')
  }
  if (uiAction.vehicle_ids.some((vehicleId) => !vehicleIds.has(vehicleId))) {
    errors.push('compare_vehicles received an invalid vehicle id.')
  }
}

const validateHighlight = (uiAction: Extract<UIAction, { type: 'highlight_vehicle' }>, errors: string[]) => {
  if (!vehicleIds.has(uiAction.id)) {
    errors.push(`Vehicle ${uiAction.id} does not exist.`)
  }
}

const validateSort = (uiAction: Extract<UIAction, { type: 'sort_vehicles' }>, errors: string[]) => {
  if (!['featured', 'price-asc', 'price-desc', 'name'].includes(uiAction.option)) {
    errors.push(`Unsupported sort option ${uiAction.option}.`)
  }
}

const buildFallbackHighlightAction = (filters: UIState['active_filters']) => {
  const fallbackVehicle = filterLocalVehicles(filters)[0] ?? filterLocalVehicles({})[0]

  return fallbackVehicle
    ? {
        type: 'update_vehicle_filters',
        filters,
        highlight_vehicle_id: fallbackVehicle.id,
      } as const
    : null
}

const repairFilterAction = (uiAction: Extract<UIAction, { type: 'update_vehicle_filters' }>, uiState: UIState) => {
  const repairedIds = uiAction.filters.ids?.filter((vehicleId) => vehicleIds.has(vehicleId))
  const hadInvalidIds = Boolean(uiAction.filters.ids && repairedIds && repairedIds.length !== uiAction.filters.ids.length)
  const hadInvalidHighlight = Boolean(uiAction.highlight_vehicle_id && !vehicleIds.has(uiAction.highlight_vehicle_id))

  if (!hadInvalidIds && !hadInvalidHighlight) {
    return null
  }

  const repairedFilters = repairedIds ? { ...uiAction.filters, ids: repairedIds } : uiAction.filters
  const fallbackFilters = {
    ...uiState.active_filters,
    ...repairedFilters,
  }
  const fallbackVehicle = filterLocalVehicles(fallbackFilters)[0] ?? filterLocalVehicles(repairedFilters)[0] ?? filterLocalVehicles({})[0]

  return {
    type: 'update_vehicle_filters',
    filters: repairedFilters,
    ...(hadInvalidHighlight && fallbackVehicle ? { highlight_vehicle_id: fallbackVehicle.id } : {}),
    ...(!hadInvalidHighlight && uiAction.highlight_vehicle_id ? { highlight_vehicle_id: uiAction.highlight_vehicle_id } : {}),
  } as const
}

export const validateUiAction = (uiAction: UIAction | null, uiState: UIState): AgentValidation => {
  if (!uiAction) {
    return buildPassedValidation()
  }

  const availableTools = new Set(getAvailableTools(uiState))
  const errors: string[] = []

  if (!availableTools.has(uiAction.type)) {
    errors.push(`Action ${uiAction.type} is not supported by the current visible components.`)
  }

  switch (uiAction.type) {
    case 'navigate':
      validateNavigate(uiAction, errors)
      break
    case 'update_vehicle_filters':
      validateFilterAction(uiAction, errors)
      break
    case 'compare_vehicles':
      validateCompare(uiAction, errors)
      break
    case 'highlight_vehicle':
      validateHighlight(uiAction, errors)
      break
    case 'sort_vehicles':
      validateSort(uiAction, errors)
      break
    default:
      break
  }

  if (errors.length === 0) {
    return buildPassedValidation()
  }

  return {
    status: 'failed',
    retries: 0,
    errors,
  }
}

export const repairUiAction = (uiAction: UIAction | null, uiState: UIState) => {
  if (!uiAction) {
    return null
  }

  if (uiAction.type === 'highlight_vehicle' && !vehicleIds.has(uiAction.id)) {
    return buildFallbackHighlightAction(uiState.active_filters)
  }

  if (uiAction.type === 'update_vehicle_filters') {
    const repairedFilterAction = repairFilterAction(uiAction, uiState)
    if (repairedFilterAction) {
      return repairedFilterAction
    }
  }

  if (uiAction.type === 'compare_vehicles' && uiState.visible_components.includes('ModalHost')) {
    return { type: 'open_modal', name: 'comparison' } as const
  }

  if (uiAction.type === 'navigate' && !validRoutes.has(uiAction.url)) {
    return { type: 'navigate', url: '/us/en/vehicles' } as const
  }

  return null
}
