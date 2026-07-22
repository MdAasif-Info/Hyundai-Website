import { describe, expect, it } from 'vitest'
import type { UIState } from '../../shared/agent.js'
import { repairUiAction, validateUiAction } from './validation.js'

const baseUiState: UIState = {
  current_page: '/us/en/suvs',
  current_component: 'VehicleGrid',
  active_filters: { body_style: 'SUVs' },
  selected_vehicle: null,
  visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
  scroll_position: 0,
  sort_option: 'featured',
  comparison_vehicle_ids: [],
  highlighted_vehicle_id: null,
  open_modal: null,
}

describe('validateUiAction', () => {
  it('fails unsupported filter values', () => {
    const validation = validateUiAction(
      {
        type: 'update_vehicle_filters',
        filters: { fuel: 'Diesel' as 'Gas' },
      },
      baseUiState,
    )

    expect(validation.status).toBe('failed')
    expect(validation.errors).toContain('Fuel filter Diesel is not allowed.')
  })

  it('accepts valid detail-page navigation routes', () => {
    const validation = validateUiAction(
      {
        type: 'navigate',
        url: '/vehicles/tucson-hybrid-2026',
      },
      baseUiState,
    )

    expect(validation.status).toBe('passed')
  })

  it('fails actions not supported by visible components', () => {
    const validation = validateUiAction(
      {
        type: 'compare_vehicles',
        vehicle_ids: ['tucson'],
      },
      { ...baseUiState, visible_components: ['VehicleGrid', 'ChatPanel'] },
    )

    expect(validation.status).toBe('failed')
    expect(validation.errors).toContain('Action compare_vehicles is not supported by the current visible components.')
  })
})

describe('repairUiAction', () => {
  it('repairs compare actions to the comparison modal when direct compare is unavailable', () => {
    const repaired = repairUiAction(
      {
        type: 'compare_vehicles',
        vehicle_ids: ['tucson', 'santa-fe'],
      },
      {
        ...baseUiState,
        visible_components: ['VehicleGrid', 'FilterBar', 'ModalHost'],
      },
    )

    expect(repaired).toEqual({ type: 'open_modal', name: 'comparison' })
  })

  it('repairs invalid routes to the vehicles landing page', () => {
    const repaired = repairUiAction(
      {
        type: 'navigate',
        url: '/does-not-exist',
      },
      baseUiState,
    )

    expect(repaired).toEqual({ type: 'navigate', url: '/us/en/vehicles' })
  })

  it('repairs stale highlight actions to a valid fallback highlighted vehicle', () => {
    const repaired = repairUiAction(
      {
        type: 'highlight_vehicle',
        id: 'deleted-vehicle-id',
      },
      baseUiState,
    )

    expect(repaired).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs' },
      highlight_vehicle_id: 'tucson-hybrid-2026',
    })
  })

  it('repairs stale filter highlight ids to a valid fallback highlighted vehicle', () => {
    const repaired = repairUiAction(
      {
        type: 'update_vehicle_filters',
        filters: { body_style: 'SUVs' },
        highlight_vehicle_id: 'deleted-vehicle-id',
      },
      baseUiState,
    )

    expect(repaired).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs' },
      highlight_vehicle_id: 'tucson-hybrid-2026',
    })
  })
})
