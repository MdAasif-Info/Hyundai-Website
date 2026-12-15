import type { Vehicle } from '../data/hyundaiData.js'
import { vehicleHasDrivetrain, vehicleHasSeats, type UIAction, type UIState } from '../../shared/agent.js'

export const HOME_ROUTE = '/us/en'

export const initialUiState: UIState = {
  current_page: HOME_ROUTE,
  current_component: 'VehicleGrid',
  active_filters: {},
  selected_vehicle: null,
  visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
  scroll_position: 0,
  sort_option: 'featured',
  comparison_vehicle_ids: [],
  highlighted_vehicle_id: null,
  open_modal: null,
}

export const routeToBodyStyle: Record<string, string | undefined> = {
  '/us/en/suvs': 'SUVs',
  '/us/en/hybrid-and-ev': 'Hybrid and EV',
  '/us/en/sedans': 'Sedans',
  '/us/en/performance': 'Performance',
  '/us/en/future-vehicles': 'Future Vehicles',
}

export const browseRoutePaths = ['/', HOME_ROUTE, ...Object.keys(routeToBodyStyle)]

export const buildInitialUiStateFromPathname = (pathname: string): UIState => {
  if (pathname.startsWith('/vehicles/')) {
    const vehicleId = pathname.replace('/vehicles/', '')

    return {
      ...initialUiState,
      current_page: pathname,
      current_component: 'VehicleDetailPage',
      selected_vehicle: vehicleId,
      highlighted_vehicle_id: vehicleId,
    }
  }

  const bodyStyle = routeToBodyStyle[pathname]
  if (bodyStyle) {
    return {
      ...initialUiState,
      current_page: pathname,
      current_component: 'VehicleGrid',
      active_filters: { body_style: bodyStyle },
    }
  }

  if (pathname === '/' || pathname === HOME_ROUTE) {
    return {
      ...initialUiState,
      current_page: HOME_ROUTE,
    }
  }

  return { ...initialUiState }
}

const vehicleMatchesCollection = (vehicle: Vehicle, bodyStyle: string) => {
  if (bodyStyle === 'Hybrid and EV') {
    return vehicle.collections.includes('Hybrid and EV')
  }

  return vehicle.collections.includes(bodyStyle as typeof vehicle.collections[number])
}

const sortVehicles = (vehicles: Vehicle[], sortOption: string | undefined) => {
  const copy = [...vehicles]
  switch (sortOption) {
    case 'price-asc':
      return copy.sort((left, right) => left.msrp - right.msrp)
    case 'price-desc':
      return copy.sort((left, right) => right.msrp - left.msrp)
    case 'name':
      return copy.sort((left, right) => left.model.localeCompare(right.model))
    default:
      return copy
  }
}

/**
 * Merges a follow-up filter into the current one. Seat bounds are one setting: a new
 * seat question ("7 seats") replaces both old bounds, so "only 5" then "7 seats" never
 * leaves an impossible 7..5 range behind.
 */
export const mergeFilters = (current: UIState['active_filters'], next: UIState['active_filters']) => {
  const base = { ...current }
  if (next.seats_min !== undefined || next.seats_max !== undefined) {
    delete base.seats_min
    delete base.seats_max
  }
  return { ...base, ...next }
}

/** True when any grid filter is set (body style, fuel, price, ids, seats, drivetrain, feature…). */
export const hasActiveFilters = (filters: UIState['active_filters']) =>
  Object.values(filters).some((value) => (Array.isArray(value) ? value.length > 0 : value !== undefined && value !== ''))

export const deriveVisibleVehicles = (vehicles: Vehicle[], uiState: UIState) => {
  const { active_filters: filters } = uiState
  const visible = vehicles.filter((vehicle) => {
    if (filters.body_style && !vehicleMatchesCollection(vehicle, filters.body_style)) {
      return false
    }

    if (filters.fuel) {
      const fuel = filters.fuel.toLowerCase()
      if (!vehicle.powertrain.toLowerCase().includes(fuel)) {
        return false
      }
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

    return true
  })

  return sortVehicles(visible, uiState.sort_option)
}

// The comparison view belongs to the turn that opened it: any later assistant turn that is not
// itself a comparison closes it (the selected comparison vehicles are kept).
export const closeComparisonUnlessComparing = (uiState: UIState, action: UIAction | null): UIState => {
  if (uiState.open_modal !== 'comparison' || action?.type === 'compare_vehicles') {
    return uiState
  }

  return {
    ...uiState,
    open_modal: null,
    current_component: uiState.current_component === 'ComparisonComponent' ? 'VehicleGrid' : uiState.current_component,
    visible_components: uiState.visible_components.filter((component) => component !== 'ComparisonComponent'),
  }
}

export const applyUiAction = (uiState: UIState, action: UIAction | null): UIState => {
  if (!action) {
    return uiState
  }

  switch (action.type) {
    case 'navigate': {
      if (action.url.startsWith('/vehicles/')) {
        const vehicleId = action.url.replace('/vehicles/', '')

        return {
          ...uiState,
          current_page: action.url,
          selected_vehicle: vehicleId,
          highlighted_vehicle_id: vehicleId,
          current_component: 'VehicleDetailPage',
        }
      }

      const bodyStyle = routeToBodyStyle[action.url]
      const activeFilters = bodyStyle ? { body_style: bodyStyle } : {}
      return {
        ...uiState,
        current_page: action.url,
        active_filters: activeFilters,
        current_component: 'VehicleGrid',
      }
    }
    case 'update_vehicle_filters':
      // A body-style-only action switches category and resets the other filters.
      // Any other filter key (fuel, price, ids, seats, drivetrain, feature…) must be kept.
      if (
        action.filters.body_style !== undefined &&
        Object.entries(action.filters).every(([key, value]) => key === 'body_style' || value === undefined)
      ) {
        return {
          ...uiState,
          current_component: 'VehicleGrid',
          highlighted_vehicle_id: action.highlight_vehicle_id ?? uiState.highlighted_vehicle_id,
          selected_vehicle: action.highlight_vehicle_id ?? uiState.selected_vehicle,
          active_filters: { body_style: action.filters.body_style },
        }
      }

      return {
        ...uiState,
        current_component: 'VehicleGrid',
        highlighted_vehicle_id: action.highlight_vehicle_id ?? uiState.highlighted_vehicle_id,
        selected_vehicle: action.highlight_vehicle_id ?? uiState.selected_vehicle,
        active_filters: action.filters.ids ? action.filters : mergeFilters(uiState.active_filters, action.filters),
      }
    case 'compare_vehicles':
      return {
        ...uiState,
        comparison_vehicle_ids: action.vehicle_ids,
        open_modal: 'comparison',
        current_component: 'ComparisonComponent',
        visible_components: [...new Set([...uiState.visible_components, 'ComparisonComponent'])],
      }
    case 'open_modal':
      return {
        ...uiState,
        open_modal: action.name,
        current_component: action.name === 'comparison' ? 'ComparisonComponent' : uiState.current_component,
        visible_components:
          action.name === 'comparison'
            ? [...new Set([...uiState.visible_components, 'ComparisonComponent'])]
            : uiState.visible_components,
      }
    case 'scroll_to_component':
      return {
        ...uiState,
        current_component: action.id,
      }
    case 'highlight_vehicle':
      return {
        ...uiState,
        highlighted_vehicle_id: action.id,
        selected_vehicle: action.id,
        current_component: 'VehicleGrid',
      }
    case 'search_vehicle':
      return {
        ...uiState,
        current_component: 'VehicleGrid',
      }
    case 'clear_filters':
      return {
        ...uiState,
        active_filters: {},
        highlighted_vehicle_id: null,
      }
    case 'sort_vehicles':
      return {
        ...uiState,
        sort_option: action.option,
      }
  }
}
