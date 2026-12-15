import { beforeEach, describe, expect, it, vi } from 'vitest'
import { vehicles } from '../../src/data/hyundaiData.ts'
import { UNANSWERABLE_INTENT, UNANSWERABLE_RESPONSE, type AgentTurnRequest, type UIState } from '../../shared/agent.js'
import { executeHeuristicAgentTurn } from './heuristicPlanner.js'

vi.mock('../storage.js', () => ({
  searchVehicles: vi.fn(),
  searchVehiclesSql: vi.fn(),
  searchOffersSql: vi.fn(),
}))

import { searchOffersSql, searchVehiclesSql } from '../storage.js'
import { searchVehicles } from '../storage.js'

const baseUiState: UIState = {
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
}

const baseRequest: AgentTurnRequest = {
  prompt: 'Show me SUVs',
  ui_state: baseUiState,
  history: [],
  last_actions: [],
  input_source: { type: 'free_text' },
}

const realVehicles = vehicles.filter((vehicle) => vehicle.id !== 'vision-concepts-2026')

const exactVehicleEfficiencyCases = [
  { prompt: 'what is the efficiency of ELANTRA Hybrid', vehicleId: 'elantra-hybrid-2026' },
  { prompt: 'what is the mpg of SONATA Hybrid', vehicleId: 'sonata-hybrid-2026' },
  { prompt: 'what is the range of IONIQ 5', vehicleId: 'ioniq-5-2026' },
  { prompt: 'what is the battery range of IONIQ 6', vehicleId: 'ioniq-6-2025' },
] as const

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
    vi.mocked(searchVehicles).mockResolvedValue([
      {
        id: 'tucson-hybrid-2026',
        year: 2026,
        model: 'TUCSON Hybrid',
        baseModelId: 'tucson',
        category: 'SUVs',
        collections: ['SUVs', 'Hybrid and EV'],
        powertrain: 'Hybrid SUV',
        msrp: 32450,
        shownPrice: 42075,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/tucson-hybrid',
        blurb: 'Popular electrified SUV balancing cabin space, efficiency, and family usability.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 0.98,
        searchDocument: 'tucson hybrid family comfort mileage suv',
      },
      {
        id: 'santa-fe-hybrid-2026',
        year: 2026,
        model: 'SANTA FE Hybrid',
        baseModelId: 'santa-fe',
        category: 'SUVs',
        collections: ['SUVs', 'Hybrid and EV'],
        powertrain: 'Three-row hybrid SUV',
        msrp: 36400,
        shownPrice: 48700,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/santa-fe-hybrid',
        blurb: 'Boxier hybrid SUV with family-oriented space and road-trip practicality.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 0.92,
        searchDocument: 'santa fe hybrid family comfort mileage suv',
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
    expect(
      response.suggestions.some(
        (suggestion) => /hybrid advantages|electric advantages|Blind-Spot View Monitor|Forward Collision-Avoidance Assist|Highway Driving Assist/i.test(suggestion),
      ),
    ).toBe(true)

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
      prompt: 'Show me the Tucson Plug-in Hybrid',
    })

    expect(response.intent).toEqual({
      type: 'view_vehicle_detail',
      vehicle_ids: ['tucson-phev-2026'],
      route: '/vehicles/tucson-phev-2026',
    })
    expect(response.ui_action).toEqual({
      type: 'navigate',
      url: '/vehicles/tucson-phev-2026',
    })
    expect(response.response).toContain('TUCSON Plug-in Hybrid')
    expect(response.response).toContain('starting at $40,325')
    expect(response.response).not.toContain('Top match:')
  })

  it('keeps non-specific exact-vehicle overview questions in filtered-list mode instead of navigating to detail', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Tell me about the TUCSON Hybrid',
    })

    expect(response.intent).toEqual({
      type: 'answer_question',
      query: 'Tell me about the TUCSON Hybrid',
      vehicle_ids: ['tucson-hybrid-2026'],
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['tucson-hybrid-2026'] },
    })
    expect(response.response).toContain('The 2026 TUCSON Hybrid is')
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
      vehicle_ids: ['tucson-2026'],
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
      vehicle_ids: ['tucson-2026'],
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

  it('answers exact vehicle performance questions with real Santa Fe Hybrid spec data instead of routing to the Performance category', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'can you tell me the performance of Santa Fe Hybrid',
    })

    expect(response.intent).toEqual({
      type: 'answer_question',
      query: 'can you tell me the performance of Santa Fe Hybrid',
      vehicle_ids: ['santa-fe-hybrid-2026'],
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['santa-fe-hybrid-2026'] },
    })
    expect(response.response).toContain('1.6L turbocharged GDI 4-cylinder hybrid powertrain')
    expect(response.response).toContain('EPA-est. efficiency: 36 city / 35 hwy')
    expect(response.response).toContain('Horsepower: 231 hp')
    expect(response.response).toContain('Torque: 271 lb-ft')
    expect(response.response).toContain('Electric motor output: 47.7-kW electric motor')
    expect(response.response).toContain('Towing capacity: Up to 4,000 lbs with available HTRAC AWD')
    expect(response.response).toContain('Drivetrain: FWD or HTRAC AWD')
    expect(response.response).not.toContain('Showing results for')
    expect(response.intent.vehicle_ids).not.toContain('santa-fe-2026')
  })

  it('answers IONIQ 5N performance questions with the N variant instead of collapsing to the base IONIQ 5', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'Tell me the performance of IONIQ 5N',
    })

    expect(response.intent).toEqual({
      type: 'answer_question',
      query: 'Tell me the performance of IONIQ 5N',
      vehicle_ids: ['ioniq-5-n-2025'],
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['ioniq-5-n-2025'] },
    })
    expect(response.response).toContain('2025 IONIQ 5 N')
    expect(response.response).toContain('641 hp')
    expect(response.response).not.toContain('2026 IONIQ 5')
    expect(response.response).not.toContain('Towing capacity: -')
  })

  it('keeps exact vehicle horsepower prompts out of the empty-grid templated filter path across the catalog', async () => {
    for (const vehicle of realVehicles) {
      const response = await executeHeuristicAgentTurn({
        ...baseRequest,
        prompt: `what is the horsepower of ${vehicle.model}`,
      })

      expect(response.intent.type).toBe('answer_question')
      expect(response.intent.vehicle_ids).toEqual([vehicle.id])
      expect(response.ui_action).toEqual({
        type: 'update_vehicle_filters',
        filters: { ids: [vehicle.id] },
      })
      expect(response.response).toContain('Horsepower:')
      expect(response.response).not.toContain('Showing results for')
    }
  })

  it('keeps exact vehicle efficiency and range prompts out of the empty-grid templated filter path', async () => {
    for (const testCase of exactVehicleEfficiencyCases) {
      const response = await executeHeuristicAgentTurn({
        ...baseRequest,
        prompt: testCase.prompt,
      })

      expect(response.intent.type).toBe('answer_question')
      expect(response.intent.vehicle_ids).toEqual([testCase.vehicleId])
      expect(response.ui_action).toEqual({
        type: 'update_vehicle_filters',
        filters: { ids: [testCase.vehicleId] },
      })
      expect(response.response).toContain('EPA-est. efficiency:')
      expect(response.response).not.toContain('Showing results for')
    }
  })

  it('summarises the key differences when opening a plain comparison', async () => {
    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'compare venue and kona' })

    expect(response.ui_action).toEqual({ type: 'compare_vehicles', vehicle_ids: ['venue-2026', 'kona-2026'] })
    expect(response.response).toMatch(/^Opening a comparison for VENUE and KONA\. Key differences: /)
    expect(response.response).toMatch(/KONA has more horsepower \(\d+ hp vs \d+ hp\)/)
    expect(response.response).toMatch(/VENUE has the lower starting price/)
    expect(response.response).not.toContain('\n')
  })

  it('opens a comparison with performance rows highlighted', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'compare IONIQ 9 vs IONIQ 5 N performance',
    })

    expect(response.ui_action).toEqual({ type: 'compare_vehicles', vehicle_ids: ['ioniq-9-2026', 'ioniq-5-n-2025'] })
    expect(response.highlighted_specs).toEqual(expect.arrayContaining(['horsepower', 'torque', 'drivetrain']))
    expect(response.response).toContain('highlighted')
  })

  it('highlights a spec on the comparison that is already open for a follow-up question', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'what about the drivetrain?',
      ui_state: {
        ...baseUiState,
        open_modal: 'comparison',
        current_component: 'ComparisonComponent',
        comparison_vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
      },
    })

    expect(response.ui_action).toEqual({ type: 'compare_vehicles', vehicle_ids: ['tucson-2026', 'santa-fe-2026'] })
    expect(response.highlighted_specs).toEqual(['drivetrain'])
  })

  it('returns highlighted spec keys and opens a 3-vehicle comparison with the requested spec highlighted', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'compare cargo space for TUCSON Hybrid, SANTA FE Hybrid, and PALISADE',
    })

    expect(response.intent).toEqual({
      type: 'compare_vehicles',
      vehicle_ids: ['tucson-hybrid-2026', 'santa-fe-hybrid-2026', 'palisade-2026'],
    })
    expect(response.ui_action).toEqual({
      type: 'compare_vehicles',
      vehicle_ids: ['tucson-hybrid-2026', 'santa-fe-hybrid-2026', 'palisade-2026'],
    })
    expect(response.highlighted_specs).toEqual(['cargoVolume'])
    expect(response.response).toContain('Cargo volume')
    expect(response.response).toContain('TUCSON Hybrid')
    expect(response.response).toContain('SANTA FE Hybrid')
    expect(response.response).toContain('PALISADE')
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

  it('keeps subjective SUV recommendations narrowed and highlights the recommended vehicle', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
      ui_state: {
        ...baseUiState,
        current_page: '/us/en/suvs',
        active_filters: { body_style: 'SUVs' },
      },
    })

    expect(response.intent).toEqual({
      type: 'filter_and_recommend',
      filters: { body_style: 'SUVs', price_max: 40000 },
      vehicle_ids: ['tucson-hybrid-2026'],
      query: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs', price_max: 40000 },
      highlight_vehicle_id: 'tucson-hybrid-2026',
    })
    expect(response.retrieval.sql_vehicle_ids).toContain('tucson-2026')
    expect(response.retrieval.sql_vehicle_ids).toContain('santa-fe-2026')
    expect(response.response).toContain('TUCSON Hybrid')
  })

  it('keeps subjective follow-up recommendations inside the current exact vehicle set', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
      ui_state: {
        ...baseUiState,
        current_page: '/us/en/suvs',
        active_filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
      },
    })

    expect(response.intent).toEqual({
      type: 'filter_and_recommend',
      filters: { body_style: 'SUVs', price_max: 40000, ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
      vehicle_ids: ['santa-fe-hybrid-2026'],
      query: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['santa-fe-hybrid-2026'] },
      highlight_vehicle_id: 'santa-fe-hybrid-2026',
    })
    expect(response.retrieval.semantic_vehicle_ids).toEqual(['santa-fe-hybrid-2026'])
    expect(response.response).toContain('SANTA FE Hybrid')
  })
})
describe('executeHeuristicAgentTurn offers', () => {
  const offer = (vehicleId: string, model: string, overrides: Record<string, unknown>) => ({
    vehicleId,
    model,
    offerType: 'finance' as const,
    title: 'Finance',
    variant: null,
    modelYear: 2026,
    region: 'CA',
    amount: null,
    apr: null,
    termMonths: 60,
    monthlyPayment: null,
    dueAtSigning: null,
    validFrom: '2026-12-01',
    validTo: '2027-01-04',
    sourceUrl: 'https://www.hyundaiusa.com/us/en/offers',
    ...overrides,
  })

  beforeEach(() => {
    vi.mocked(searchOffersSql).mockReset()
  })

  it('opens the detail page and quotes only retrieved offers for a named vehicle', async () => {
    vi.mocked(searchOffersSql).mockResolvedValue([
      offer('tucson-2026', 'Tucson', { offerType: 'lease', monthlyPayment: 359, termMonths: 36, dueAtSigning: 0 }),
      offer('tucson-2026', 'Tucson', { apr: 0 }),
    ])

    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'Any lease deals on the Tucson?' })

    expect(vi.mocked(searchOffersSql)).toHaveBeenCalledWith(
      expect.objectContaining({ vehicle_ids: ['tucson-2026'], offer_type: 'lease' }),
    )
    expect(response.ui_action).toEqual({ type: 'navigate', url: '/vehicles/tucson-2026' })
    expect(response.tools_called).toContain('search_offers')
    expect(response.response).toContain('0% APR for 60 months')
    expect(response.response).toContain('$359/mo lease for 36 months, $0 due at signing')
    expect(response.response).toContain('Jan 4, 2027')
  })

  it('narrows the grid to vehicles with matching offers when no vehicle is named', async () => {
    vi.mocked(searchOffersSql).mockResolvedValue([
      offer('santa-fe-2026', 'Santa Fe', { apr: 0 }),
      offer('tucson-2026', 'Tucson', { apr: 1.9 }),
    ])

    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'Which SUVs have 0% APR financing?' })

    expect(vi.mocked(searchOffersSql)).toHaveBeenCalledWith(
      expect.objectContaining({ body_style: 'SUVs', offer_type: 'finance', apr_max: 0 }),
    )
    expect(response.ui_action).toMatchObject({ type: 'update_vehicle_filters', filters: { ids: ['santa-fe-2026', 'tucson-2026'] } })
    expect(response.response).toMatch(/^Showing 2 vehicles with current 0% APR financing offers/)
  })

  it('says so when there are no current offers', async () => {
    vi.mocked(searchOffersSql).mockResolvedValue([])

    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'Any rebates on the Venue?' })

    expect(response.ui_action?.type).not.toBe('navigate')
    expect(response.response).toContain("couldn't find any current savings offers")
  })

  it('handles "0% APR for 60 mo" with a rate and term filter', async () => {
    vi.mocked(searchOffersSql).mockResolvedValue([
      offer('santa-fe-2026', 'SANTA FE', { apr: 0, termMonths: 60 }),
      offer('tucson-2026', 'TUCSON', { apr: 0, termMonths: 60 }),
    ])

    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'can you show me cars with 0% APR for 60 mo' })

    expect(vi.mocked(searchOffersSql)).toHaveBeenCalledWith(
      expect.objectContaining({ offer_type: 'finance', apr_max: 0, term_months: 60, body_style: undefined }),
    )
    expect(response.ui_action).toEqual({ type: 'update_vehicle_filters', filters: { ids: ['santa-fe-2026', 'tucson-2026'] } })
    expect(response.response).toMatch(/^Showing 2 vehicles with current 0% APR financing for 60 months offers/)
  })

  it('ranks "max savings", highlights the winner and suggests offer follow-ups', async () => {
    vi.mocked(searchOffersSql).mockResolvedValue([
      offer('kona-2026', 'KONA', { offerType: 'cash', amount: 1500 }),
      offer('tucson-2026', 'TUCSON', { offerType: 'cash', amount: 3000 }),
      offer('venue-2026', 'VENUE', { offerType: 'cash', amount: 500 }),
    ])

    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'show me cars with max savings' })

    expect(vi.mocked(searchOffersSql)).toHaveBeenCalledWith(expect.objectContaining({ offer_type: 'cash' }))
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['tucson-2026', 'kona-2026', 'venue-2026'] },
      highlight_vehicle_id: 'tucson-2026',
    })
    expect(response.response).toMatch(/^The biggest savings right now: Up to \$3,000 in savings on the 2026 TUCSON/)
    expect(response.suggestions).toEqual(expect.arrayContaining(['Show me all offers on the TUCSON', 'Compare TUCSON and KONA']))
    expect(response.suggestions.join(' ')).not.toMatch(/biggest savings/)
  })

  it('does not treat "what does X offer" as an offer question', async () => {
    await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'What hybrid advantages does TUCSON Hybrid offer?' })

    expect(vi.mocked(searchOffersSql)).not.toHaveBeenCalled()
  })
})

describe('executeHeuristicAgentTurn seats and drivetrain', () => {
  it.each([
    ['which cars have AWD', { drivetrain: 'AWD' }, 'Showing Hyundai vehicles with AWD available.'],
    ['which cars have 7 seater', { seats_min: 7 }, 'Showing Hyundai vehicles with 7+ seats.'],
    ['show me seven seater SUVs under $50k', { body_style: 'SUVs', price_max: 50000, seats_min: 7 }, 'Showing Hyundai SUVs under $50,000 with 7+ seats.'],
    ['which cars have only 5 seats', { seats_min: 5, seats_max: 5 }, 'Showing Hyundai vehicles with exactly 5 seats.'],
    ['show me cars with less than 7 seats', { seats_max: 6 }, 'Showing Hyundai vehicles with up to 6 seats.'],
  ])('%s', async (prompt, filters, text) => {
    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt })

    expect(response.ui_action).toEqual({ type: 'update_vehicle_filters', filters })
    expect(response.response).toBe(text)
  })

  it('keeps the current category and adds the seat filter', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'which cars have 7 seater',
      ui_state: { ...baseUiState, current_page: '/us/en/suvs', active_filters: { body_style: 'SUVs' } },
    })

    expect(response.ui_action).toEqual({ type: 'update_vehicle_filters', filters: { body_style: 'SUVs', seats_min: 7 } })
    expect(response.response).toBe('Showing Hyundai SUVs with 7+ seats.')
  })

  it('drops a pinned vehicle set so the question covers the whole lineup', async () => {
    const response = await executeHeuristicAgentTurn({
      ...baseRequest,
      prompt: 'which cars have AWD',
      ui_state: { ...baseUiState, active_filters: { ids: ['venue-2026'] } },
    })

    expect(response.ui_action).toEqual({ type: 'update_vehicle_filters', filters: { drivetrain: 'AWD' } })
  })
})

describe('executeHeuristicAgentTurn unanswerable questions', () => {
  it('asks the user to rephrase instead of acting or listing cars', async () => {
    const response = await executeHeuristicAgentTurn({ ...baseRequest, prompt: 'what is the capital of France' })

    expect(response.intent.type).toBe(UNANSWERABLE_INTENT)
    expect(response.response).toBe(UNANSWERABLE_RESPONSE)
    expect(response.ui_action).toBeNull()
    expect(response.suggestions?.length).toBeGreaterThan(0)
  })
})
