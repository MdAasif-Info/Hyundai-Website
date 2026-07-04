import { beforeEach, describe, expect, it, vi } from 'vitest'
import { vehicles } from '../../src/data/hyundaiData.ts'
import type { AgentTurnRequest } from '../../shared/agent.js'
import { executeHeuristicAgentTurn } from './heuristicPlanner.js'

vi.mock('../storage.js', () => ({
  searchVehicles: vi.fn(),
  searchVehiclesSql: vi.fn(),
}))

import { searchVehiclesSql } from '../storage.js'

const baseRequest: AgentTurnRequest = {
  prompt: 'Show me SUVs',
  ui_state: {
    current_page: '/us/en',
    current_component: 'VehicleGrid',
    active_filters: {},
    selected_vehicle: null,
    visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
    scroll_position: 0,
    sort_option: 'featured',
    comparison_vehicle_ids: [],
    highlighted_vehicle_id: null,
    open_modal: null,
  },
  history: [],
  last_actions: [],
  input_source: { type: 'free_text' },
}

describe('executeHeuristicAgentTurn', () => {
  beforeEach(() => {
    vi.mocked(searchVehiclesSql).mockResolvedValue([
      {
        id: 'venue-2026',
        year: 2026,
        model: 'VENUE',
        baseModelId: 'venue',
        category: 'SUVs',
        collections: ['SUVs'],
        powertrain: 'Subcompact SUV',
        msrp: 20550,
        shownPrice: 22825,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/venue',
        blurb: 'Entry-point SUV.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 1,
        searchDocument: 'venue suv',
      },
      {
        id: 'tucson-2026',
        year: 2026,
        model: 'TUCSON',
        baseModelId: 'tucson',
        category: 'Hybrid and EV',
        collections: ['SUVs'],
        powertrain: 'Gas SUV',
        msrp: 29450,
        shownPrice: 39425,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/tucson',
        blurb: 'Core Hyundai SUV.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 1,
        searchDocument: 'tucson suv',
      },
      {
        id: 'santa-fe-2026',
        year: 2026,
        model: 'SANTA FE',
        baseModelId: 'santa-fe',
        category: 'Hybrid and EV',
        collections: ['SUVs'],
        powertrain: 'Three-row SUV',
        msrp: 35050,
        shownPrice: 47600,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/santa-fe',
        blurb: 'Three-row SUV.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 1,
        searchDocument: 'santa fe suv',
      },
    ])
  })

  it('keeps budget constraints on SUV filter prompts instead of downgrading to plain navigation', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me SUVs under $40k',
    })

    expect(response.intent.filters).toEqual({ body_style: 'SUVs', price_max: 40000 })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs', price_max: 40000 },
    })
    expect(response.retrieval.sql_vehicle_ids).toContain('tucson-2026')
    expect(response.retrieval.sql_vehicle_ids).toContain('santa-fe-2026')
    expect(response.retrieval.sql_vehicle_ids).not.toContain('ioniq-5-n-2025')
    expect(response.response).toContain('under $40,000')
  })

  it('produces SUV-specific follow-up suggestions grounded in the returned result set', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me SUVs',
    })

    expect(response.suggestions.length).toBeGreaterThanOrEqual(2)
    expect(response.suggestions.length).toBeLessThanOrEqual(5)
    expect(response.suggestions.some((suggestion) => /sedan/i.test(suggestion))).toBe(false)
    expect(response.suggestions.some((suggestion) => suggestion.includes('Compare TUCSON and SANTA FE'))).toBe(true)
    expect(response.suggestions.some((suggestion) => suggestion.includes('Compare VENUE and SANTA FE'))).toBe(false)

    const priceSuggestion = response.suggestions.find((suggestion) => /under \$/i.test(suggestion))
    expect(priceSuggestion).toBeDefined()

    const matched = priceSuggestion?.match(/\$([\d,]+)/)
    const threshold = matched ? Number(matched[1]!.replaceAll(',', '')) : NaN

    expect(threshold).toBeGreaterThanOrEqual(20550)
    expect(threshold).toBeLessThanOrEqual(35050)
  })

  it('compares the base Tucson and Santa Fe models when the prompt names those families', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Compare Tucson and Santa Fe',
    })

    expect(response.ui_action).toEqual({
      type: 'compare_vehicles',
      vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
    })
    expect(response.response).toContain('TUCSON')
    expect(response.response).toContain('SANTA FE')
  })

  it('compares explicitly named hybrid variants without collapsing to overlapping base aliases', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Compare Palisade hybrid and Tucson plugin hybrid',
    })

    expect(response.ui_action).toEqual({
      type: 'compare_vehicles',
      vehicle_ids: ['palisade-hybrid-2026', 'tucson-phev-2026'],
    })
    expect(response.response).toContain('PALISADE Hybrid')
    expect(response.response).toContain('TUCSON Plug-in Hybrid')
  })

  it('navigates to a single matched vehicle detail page when navigate is available', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me the Tucson Hybrid',
    })

    expect(response.intent).toEqual({
      type: 'view_vehicle_detail',
      vehicle_ids: ['tucson-hybrid-2026'],
      route: '/vehicles/tucson-hybrid-2026',
    })
    expect(response.ui_action).toEqual({
      type: 'navigate',
      url: '/vehicles/tucson-hybrid-2026',
    })
    expect(response.response).toContain('Opening 2026 TUCSON Hybrid.')
  })

  it('keeps an exact vehicle plus budget prompt in filtered-list mode instead of dropping the price constraint', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me the Tucson under $30k',
    })

    expect(response.intent).toEqual({
      type: 'find_vehicles',
      filters: {
        price_max: 30000,
        ids: ['tucson-2026'],
      },
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: {
        price_max: 30000,
        ids: ['tucson-2026'],
      },
    })
    expect(response.response).toContain('TUCSON')
    expect(response.response).toContain('under $30,000')
  })

  it('keeps an exact vehicle plus fuel constraint in filtered-list mode instead of routing to detail', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me the Tucson gas',
    })

    expect(response.intent).toEqual({
      type: 'find_vehicles',
      filters: {
        fuel: 'Gas',
        ids: ['tucson-2026'],
      },
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: {
        fuel: 'Gas',
        ids: ['tucson-2026'],
      },
    })
    expect(response.response).toContain('TUCSON')
    expect(response.response).toContain('gas')
  })

  it('routes Future Concepts back to the future-vehicles list instead of opening the standard vehicle detail page', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me Future Concepts',
    })

    expect(response.intent).toEqual({
      type: 'find_vehicles',
      filters: { body_style: 'Future Vehicles' },
      route: '/us/en/future-vehicles',
    })
    expect(response.ui_action).toEqual({
      type: 'navigate',
      url: '/us/en/future-vehicles',
    })
    expect(response.response).toContain('Future Vehicles')
  })

  it('keeps SUV filter actions working when SQL retrieval is unavailable', async () => {
    vi.mocked(searchVehiclesSql).mockRejectedValueOnce(new Error('db unavailable'))

    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Can you provide me with the list of SUVs',
    })

    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs' },
    })
    expect(response.retrieval.sql_vehicle_ids).toContain('tucson-2026')
    expect(response.retrieval.sql_vehicle_ids).toContain('santa-fe-2026')
    expect(response.response).toContain('Showing Hyundai SUVs')
  })

  it('treats the Hybrid and EV category button as a pure category selection', async () => {
    vi.mocked(searchVehiclesSql).mockRejectedValueOnce(new Error('db unavailable'))

    const expectedIds = vehicles
      .filter((vehicle) => vehicle.collections.includes('Hybrid and EV'))
      .map((vehicle) => vehicle.id)
      .sort()

    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Show me Hybrid and EV vehicles',
      input_source: { type: 'category_button', category: 'Hybrid and EV' },
    })

    expect(response.intent.filters).toEqual({ body_style: 'Hybrid and EV' })
    expect(response.ui_action).toEqual({
      type: 'navigate',
      url: '/us/en/hybrid-and-ev',
    })
    expect([...response.retrieval.sql_vehicle_ids].sort()).toEqual(expectedIds)
    expect(response.retrieval.sql_vehicle_ids).toContain('elantra-hybrid-2026')
    expect(response.retrieval.sql_vehicle_ids).toContain('sonata-hybrid-2026')
    expect(response.retrieval.sql_vehicle_ids).toContain('palisade-hybrid-2026')
  })
})