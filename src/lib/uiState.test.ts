import { describe, expect, it } from 'vitest'
import type { UIAction } from '../../shared/agent'
import { vehicles } from '../data/hyundaiData'
import {
  applyUiAction,
  closeComparisonUnlessComparing,
  buildInitialUiStateFromPathname,
  deriveVisibleVehicles,
  hasActiveFilters,
  HOME_ROUTE,
  initialUiState,
} from './uiState'

describe('closeComparisonUnlessComparing', () => {
  const comparing = applyUiAction(initialUiState, { type: 'compare_vehicles', vehicle_ids: ['venue', 'kona'] })

  it('closes an open comparison when the next turn is something else, keeping the selection', () => {
    for (const action of [{ type: 'update_vehicle_filters', filters: { body_style: 'SUV' } } as const, null]) {
      const next = closeComparisonUnlessComparing(applyUiAction(comparing, action), action)
      expect(next.open_modal).toBeNull()
      expect(next.current_component).toBe('VehicleGrid')
      expect(next.visible_components).not.toContain('ComparisonComponent')
      expect(next.comparison_vehicle_ids).toEqual(['venue', 'kona'])
    }
  })

  it('keeps the view open for a new comparison', () => {
    const action: UIAction = { type: 'compare_vehicles', vehicle_ids: ['tucson', 'santa-fe'] }
    expect(closeComparisonUnlessComparing(applyUiAction(comparing, action), action).open_modal).toBe('comparison')
  })
})

describe('hasActiveFilters', () => {
  it('treats seat, drivetrain and feature filters as active so the grid replaces the landing page', () => {
    expect(hasActiveFilters({})).toBe(false)
    expect(hasActiveFilters({ ids: [] })).toBe(false)
    expect(hasActiveFilters({ seats_min: 5, seats_max: 5 })).toBe(true)
    expect(hasActiveFilters({ drivetrain: 'AWD' })).toBe(true)
    expect(hasActiveFilters({ feature_query: 'Blind-Spot View Monitor' })).toBe(true)
  })
})

describe('deriveVisibleVehicles', () => {
  it('replaces both seat bounds when a new seat question follows "only 5 seats"', () => {
    const onlyFive = applyUiAction(initialUiState, { type: 'update_vehicle_filters', filters: { seats_min: 5, seats_max: 5 } })
    const sevenPlus = applyUiAction(onlyFive, { type: 'update_vehicle_filters', filters: { seats_min: 7 } })

    expect(sevenPlus.active_filters).toEqual({ seats_min: 7 })
    const visible = deriveVisibleVehicles(vehicles, sevenPlus)
    expect(visible.length).toBeGreaterThan(0)
    expect(visible.every((vehicle) => (vehicle.seating ?? 0) >= 7)).toBe(true)
  })

  it('keeps seat and drivetrain filters that come with a body style', () => {
    const onSuvPage = { ...initialUiState, active_filters: { body_style: 'SUVs' } }
    const next = applyUiAction(onSuvPage, {
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs', seats_min: 7, drivetrain: 'AWD' },
    })

    expect(next.active_filters).toEqual({ body_style: 'SUVs', seats_min: 7, drivetrain: 'AWD' })
    const visible = deriveVisibleVehicles(vehicles, next)
    expect(visible.length).toBeGreaterThan(0)
    expect(visible.every((vehicle) => (vehicle.seating ?? 0) >= 7)).toBe(true)
  })

  it('filters by minimum seats and drivetrain', () => {
    const exactlyFive = deriveVisibleVehicles(vehicles, { ...initialUiState, active_filters: { seats_min: 5, seats_max: 5 } })
    expect(exactlyFive.length).toBeGreaterThan(0)
    expect(exactlyFive.every((vehicle) => vehicle.seating === 5)).toBe(true)
    expect(exactlyFive.some((vehicle) => vehicle.category === 'Future Vehicles')).toBe(false)

    const withSeats = deriveVisibleVehicles(vehicles, { ...initialUiState, active_filters: { seats_min: 7 } })
    const withAwd = deriveVisibleVehicles(vehicles, { ...initialUiState, active_filters: { drivetrain: 'AWD' } })

    expect(withSeats.length).toBeGreaterThan(0)
    expect(withSeats.every((vehicle) => (vehicle.seating ?? 0) >= 7)).toBe(true)
    expect(withSeats.length).toBeLessThan(vehicles.length)
    expect(withAwd.length).toBeGreaterThan(0)
    expect(withAwd.every((vehicle) => /AWD|HTRAC|all-wheel/i.test(vehicle.drivetrain ?? ''))).toBe(true)
    expect(withAwd.length).toBeLessThan(vehicles.length)
  })

  it('filters and sorts visible vehicles from UI state', () => {
    const visible = deriveVisibleVehicles(vehicles, {
      ...initialUiState,
      active_filters: {
        body_style: 'SUVs',
        fuel: 'Hybrid',
        price_max: 45000,
      },
      sort_option: 'price-asc',
    })

    expect(visible.length).toBeGreaterThan(0)
    expect(visible.every((vehicle) => vehicle.collections.includes('SUVs'))).toBe(true)
    expect(visible.every((vehicle) => vehicle.powertrain.toLowerCase().includes('hybrid'))).toBe(true)
    expect(visible.every((vehicle) => vehicle.msrp <= 45000)).toBe(true)
    expect(visible[0]!.msrp).toBeLessThanOrEqual(visible[visible.length - 1]!.msrp)
  })

  it('shows the full Hyundai SUV menu inventory for the SUVs tab', () => {
    const visible = deriveVisibleVehicles(vehicles, {
      ...initialUiState,
      active_filters: { body_style: 'SUVs' },
    })

    expect(visible).toHaveLength(13)
    expect(visible.some((vehicle) => vehicle.model === 'TUCSON Plug-in Hybrid')).toBe(true)
    expect(visible.some((vehicle) => vehicle.model === 'IONIQ 5')).toBe(true)
    expect(visible.some((vehicle) => vehicle.model === 'SANTA CRUZ')).toBe(true)
  })
})

describe('applyUiAction', () => {
  it('applies navigation by updating the route and derived body style', () => {
    const nextState = applyUiAction(initialUiState, { type: 'navigate', url: '/us/en/sedans' })

    expect(nextState.current_page).toBe('/us/en/sedans')
    expect(nextState.active_filters.body_style).toBe('Sedans')
    expect(nextState.current_component).toBe('VehicleGrid')
  })

  it('applies vehicle-detail navigation by selecting the vehicle and switching the current component', () => {
    const nextState = applyUiAction(initialUiState, {
      type: 'navigate',
      url: '/vehicles/tucson-2026',
    })

    expect(nextState.current_page).toBe('/vehicles/tucson-2026')
    expect(nextState.selected_vehicle).toBe('tucson-2026')
    expect(nextState.highlighted_vehicle_id).toBe('tucson-2026')
    expect(nextState.current_component).toBe('VehicleDetailPage')
  })

  it('opens comparison modal and tracks comparison vehicles', () => {
    const nextState = applyUiAction(initialUiState, {
      type: 'compare_vehicles',
      vehicle_ids: ['tucson', 'santa-fe'],
    })

    expect(nextState.open_modal).toBe('comparison')
    expect(nextState.current_component).toBe('ComparisonComponent')
    expect(nextState.comparison_vehicle_ids).toEqual(['tucson', 'santa-fe'])
    expect(nextState.visible_components).toContain('ComparisonComponent')
  })

  it('clears filters and highlighted vehicle state', () => {
    const nextState = applyUiAction(
      {
        ...initialUiState,
        active_filters: { body_style: 'SUVs', price_max: 40000 },
        highlighted_vehicle_id: 'tucson',
      },
      { type: 'clear_filters' },
    )

    expect(nextState.active_filters).toEqual({})
    expect(nextState.highlighted_vehicle_id).toBeNull()
  })

  it('treats a body-style-only filter update as a fresh category selection', () => {
    const nextState = applyUiAction(
      {
        ...initialUiState,
        active_filters: { body_style: 'SUVs', fuel: 'Hybrid', price_max: 40000 },
      },
      { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
    )

    expect(nextState.active_filters).toEqual({ body_style: 'SUVs' })
  })

  it('applies filter-plus-highlight actions without losing the narrowing filters', () => {
    const nextState = applyUiAction(initialUiState, {
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs', price_max: 40000 },
      highlight_vehicle_id: 'tucson-hybrid-2026',
    })

    expect(nextState.active_filters).toEqual({ body_style: 'SUVs', price_max: 40000 })
    expect(nextState.highlighted_vehicle_id).toBe('tucson-hybrid-2026')
    expect(nextState.selected_vehicle).toBe('tucson-hybrid-2026')
  })

  it('treats ids-based filter actions as an exact resolved vehicle set instead of merging stale filters', () => {
    const nextState = applyUiAction(
      {
        ...initialUiState,
        active_filters: { body_style: 'SUVs', price_max: 30000 },
      },
      {
        type: 'update_vehicle_filters',
        filters: { ids: ['santa-fe-2026', 'palisade-2026'] },
        highlight_vehicle_id: 'santa-fe-2026',
      },
    )

    expect(nextState.active_filters).toEqual({ ids: ['santa-fe-2026', 'palisade-2026'] })
    expect(nextState.highlighted_vehicle_id).toBe('santa-fe-2026')
    expect(nextState.selected_vehicle).toBe('santa-fe-2026')
  })
})

describe('buildInitialUiStateFromPathname', () => {
  it('hydrates the home route from root and canonical browse urls', () => {
    expect(buildInitialUiStateFromPathname('/')).toEqual({
      ...initialUiState,
      current_page: HOME_ROUTE,
    })

    expect(buildInitialUiStateFromPathname('/us/en')).toEqual({
      ...initialUiState,
      current_page: HOME_ROUTE,
    })
  })

  it('hydrates category routes into browse filters', () => {
    expect(buildInitialUiStateFromPathname('/us/en/suvs')).toEqual({
      ...initialUiState,
      current_page: '/us/en/suvs',
      current_component: 'VehicleGrid',
      active_filters: { body_style: 'SUVs' },
    })

    expect(buildInitialUiStateFromPathname('/us/en/sedans').active_filters).toEqual({ body_style: 'Sedans' })
    expect(buildInitialUiStateFromPathname('/us/en/performance').active_filters).toEqual({ body_style: 'Performance' })
    expect(buildInitialUiStateFromPathname('/us/en/hybrid-and-ev').active_filters).toEqual({ body_style: 'Hybrid and EV' })
    expect(buildInitialUiStateFromPathname('/us/en/future-vehicles').active_filters).toEqual({ body_style: 'Future Vehicles' })
  })

  it('hydrates detail routes into selected vehicle state', () => {
    expect(buildInitialUiStateFromPathname('/vehicles/tucson-2026')).toEqual({
      ...initialUiState,
      current_page: '/vehicles/tucson-2026',
      current_component: 'VehicleDetailPage',
      selected_vehicle: 'tucson-2026',
      highlighted_vehicle_id: 'tucson-2026',
    })
  })
})
