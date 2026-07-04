import { describe, expect, it } from 'vitest'
import { vehicles } from '../data/hyundaiData'
import { applyUiAction, deriveVisibleVehicles, initialUiState } from './uiState'

describe('deriveVisibleVehicles', () => {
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
})
