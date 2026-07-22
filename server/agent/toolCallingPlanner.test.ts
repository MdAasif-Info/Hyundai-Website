import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildFollowUpSuggestions, resolveSuggestionContext } from './followUpSuggestions.js'
import { vehicles } from '../../src/data/hyundaiData.ts'
import type { AgentTurnRequest, UIState } from '../../shared/agent.js'
import { searchVehicles, searchVehiclesSql } from '../storage.js'

vi.mock('../storage.js', () => ({
  searchVehicles: vi.fn(),
  searchVehiclesSql: vi.fn(),
}))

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

const originalFetch = globalThis.fetch

const loadPlanner = async () => {
  process.env.OPENAI_API_KEY = 'test-key'
  process.env.PLANNER_PROVIDER = 'openai'
  process.env.PLANNER_MODEL = 'gpt-5.4'
  process.env.PLANNER_MAX_ITERATIONS = '6'
  vi.resetModules()
  return import('./toolCallingPlanner.js')
}

describe('executeToolCallingAgentTurn', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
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

  afterEach(() => {
    globalThis.fetch = originalFetch
    delete process.env.OPENAI_API_KEY
    delete process.env.PLANNER_PROVIDER
    delete process.env.PLANNER_MODEL
    delete process.env.PLANNER_MAX_ITERATIONS
  })

  it('deterministically navigates to a single exact vehicle detail page without calling the LLM', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'show me the Tucson Plug-in Hybrid',
    })

    expect(fetchMock).not.toHaveBeenCalled()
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
  }, 10000)

  it('deterministically keeps non-specific exact-vehicle overview questions in filtered-list mode without calling the LLM', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'Tell me about the TUCSON Hybrid',
    })

    expect(fetchMock).not.toHaveBeenCalled()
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

  it('deterministically keeps mixed exact-vehicle prompts in filtered-list mode without calling the LLM', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'show me the Tucson gas',
    })

    expect(fetchMock).not.toHaveBeenCalled()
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

  it('deterministically opens comparison for explicitly named vehicles without calling the LLM', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'compare Tucson and Santa Fe',
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(response.intent).toEqual({
      type: 'compare_vehicles',
      vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
    })
    expect(response.ui_action).toEqual({
      type: 'compare_vehicles',
      vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
    })
    expect(response.response).toContain('Opening a comparison')
  })

  it('deterministically resolves safety-feature list prompts without calling the LLM', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    vi.mocked(searchVehiclesSql).mockResolvedValueOnce([
      {
        id: 'tucson-2026',
        year: 2026,
        model: 'TUCSON',
        baseModelId: 'tucson',
        category: 'SUVs',
        collections: ['SUVs'],
        powertrain: 'Gas SUV',
        msrp: 28705,
        shownPrice: 32800,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/tucson',
        blurb: 'Well-rounded compact SUV.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 1,
        searchDocument: 'tucson blind spot view monitor',
      },
      {
        id: 'ioniq-5-2026',
        year: 2026,
        model: 'IONIQ 5',
        baseModelId: 'ioniq-5',
        category: 'Hybrid and EV',
        collections: ['Hybrid and EV'],
        powertrain: 'Electric SUV',
        msrp: 35000,
        shownPrice: 45075,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/ioniq-5',
        blurb: 'Fast-charging EV crossover.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 1,
        searchDocument: 'ioniq 5 blind spot view monitor',
      },
    ])

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'can yuo provide me witht e list of cars the have blind view moniter',
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(searchVehiclesSql).toHaveBeenCalledWith(
      expect.objectContaining({ feature_query: 'Blind-Spot View Monitor (BVM)' }),
      24,
    )
    expect(response.intent.vehicle_ids).toEqual(['tucson-2026', 'ioniq-5-2026'])
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['tucson-2026', 'ioniq-5-2026'] },
    })
    expect(response.response).toContain('The following Hyundai models are available with Blind-Spot View Monitor (BVM):')
    expect(response.response).toContain('- 2026 TUCSON')
    expect(response.response).toContain('- 2026 IONIQ 5')
  })

  it('deterministically answers the Santa Fe Hybrid performance prompt without collapsing into a Performance category filter', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'can you tell me the performance of Santa Fe Hybrid',
    })

    expect(fetchMock).not.toHaveBeenCalled()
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
    expect(response.response).not.toContain('Showing results for')
  })

  it('deterministically resolves IONIQ 5N performance prompts to the N variant and omits placeholder dashes', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'Tell me the performance of IONIQ 5N',
    })

    expect(fetchMock).not.toHaveBeenCalled()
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

  it('deterministically keeps exact vehicle horsepower prompts out of the empty-grid templated filter path across the catalog', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()

    for (const vehicle of realVehicles) {
      const response = await executeToolCallingAgentTurn({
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

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deterministically keeps exact vehicle efficiency and range prompts out of the empty-grid templated filter path', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()

    for (const testCase of exactVehicleEfficiencyCases) {
      const response = await executeToolCallingAgentTurn({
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

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('deterministically resolves FCA-Ped prompts to the normalized pedestrian-detection feature family', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    vi.mocked(searchVehiclesSql).mockResolvedValueOnce([
      {
        id: 'elantra-2026',
        year: 2026,
        model: 'ELANTRA',
        baseModelId: 'elantra',
        category: 'Sedans',
        collections: ['Sedans'],
        powertrain: 'Gas sedan',
        msrp: 22625,
        shownPrice: 26000,
        href: 'https://www.hyundaiusa.com/us/en/vehicles/elantra',
        blurb: 'Compact sedan.',
        color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
        sourceImageUrl: undefined,
        score: 1,
        searchDocument: 'elantra fca ped',
      },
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
        searchDocument: 'venue fca ped',
      },
    ])

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'Can you provide me with the list of cars havig Forward Collision-Avoidance Assist with Pedestrian Detection (FCA-Ped)',
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(searchVehiclesSql).toHaveBeenCalledWith(
      expect.objectContaining({ feature_query: 'Forward Collision-Avoidance Assist with Pedestrian Detection (FCA-Ped)' }),
      24,
    )
    expect(response.intent.vehicle_ids).toEqual(['elantra-2026', 'venue-2026'])
    expect(response.response).toContain('The following Hyundai models are available with Forward Collision-Avoidance Assist with Pedestrian Detection (FCA-Ped):')
  })

  it('deterministically returns highlighted spec keys and supports 3-vehicle spec comparisons', async () => {
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'compare cargo space for TUCSON Hybrid, SANTA FE Hybrid, and PALISADE',
    })

    expect(response.intent).toEqual({
      type: 'answer_question',
      query: 'compare cargo space for TUCSON Hybrid, SANTA FE Hybrid, and PALISADE',
      vehicle_ids: ['tucson-hybrid-2026', 'santa-fe-hybrid-2026', 'palisade-2026'],
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['tucson-hybrid-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
    })
    expect(response.highlighted_specs).toEqual(['cargoVolume'])
    expect(response.response).toContain('Cargo volume')
    expect(response.response).toContain('TUCSON Hybrid')
    expect(response.response).toContain('SANTA FE Hybrid')
    expect(response.response).toContain('PALISADE')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses grounded follow-up suggestions instead of trusting raw model suggestions', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  id: 'call_update',
                  type: 'function',
                  function: {
                    name: 'update_vehicle_filters',
                    arguments: JSON.stringify({ filters: { body_style: 'SUVs' } }),
                  },
                },
                {
                  id: 'call_final',
                  type: 'function',
                  function: {
                    name: 'submit_final_answer',
                    arguments: JSON.stringify({
                      intent: { type: 'find_vehicles', filters: { body_style: 'SUVs' } },
                      response: 'Showing Hyundai SUVs.',
                      suggestions: ['Book a service appointment', 'Find a dealer in Texas'],
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 200, completion_tokens: 40 },
      }),
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'show me SUVs',
    })

    const expectedSuggestions = buildFollowUpSuggestions(
      resolveSuggestionContext({
        uiAction: { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
        retrieval: { sql_vehicle_ids: [], semantic_vehicle_ids: [] },
        currentFilters: {},
        detectedCategory: 'SUVs',
      }),
    )

    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs' },
    })
    expect(response.suggestions).toEqual(expectedSuggestions)
    expect(response.suggestions).not.toContain('Book a service appointment')
    expect(response.suggestions).not.toContain('Find a dealer in Texas')
  })

  it('preserves filter-plus-highlight actions for subjective SUV recommendations', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  id: 'call_search',
                  type: 'function',
                  function: {
                    name: 'searchVehicles',
                    arguments: JSON.stringify({ body_style: 'SUVs', price_max: 40000 }),
                  },
                },
                {
                  id: 'call_knowledge',
                  type: 'function',
                  function: {
                    name: 'searchKnowledge',
                    arguments: JSON.stringify({
                      query: 'best for a family of 5, comfort, good mileage, under $40k',
                    }),
                  },
                },
                {
                  id: 'call_update',
                  type: 'function',
                  function: {
                    name: 'update_vehicle_filters',
                    arguments: JSON.stringify({
                      filters: { body_style: 'SUVs', price_max: 40000 },
                    }),
                  },
                },
                {
                  id: 'call_highlight',
                  type: 'function',
                  function: {
                    name: 'highlight_vehicle',
                    arguments: JSON.stringify({ id: 'tucson-hybrid-2026' }),
                  },
                },
                {
                  id: 'call_final',
                  type: 'function',
                  function: {
                    name: 'submit_final_answer',
                    arguments: JSON.stringify({
                      intent: {
                        type: 'filter_and_recommend',
                        filters: { body_style: 'SUVs', price_max: 40000 },
                        vehicle_ids: ['tucson-hybrid-2026'],
                        query: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
                      },
                      response:
                        'I filtered to SUVs under $40k and highlighted the TUCSON Hybrid because it best balances family comfort and mileage.',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 300, completion_tokens: 90 },
      }),
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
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
    expect(response.response).toContain('TUCSON Hybrid')
  })

  it('reconciles named factual vehicle sets into ids-based grid narrowing actions even when the model omits vehicle_ids', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  id: 'call_knowledge',
                  type: 'function',
                  function: {
                    name: 'searchKnowledge',
                    arguments: JSON.stringify({ query: 'which SUV has three rows?' }),
                  },
                },
                {
                  id: 'call_highlight',
                  type: 'function',
                  function: {
                    name: 'highlight_vehicle',
                    arguments: JSON.stringify({ id: 'santa-fe-2026' }),
                  },
                },
                {
                  id: 'call_final',
                  type: 'function',
                  function: {
                    name: 'submit_final_answer',
                    arguments: JSON.stringify({
                      intent: {
                        type: 'answer_and_highlight',
                        query: 'which SUV has three rows?',
                      },
                      response:
                        'Hyundai’s three-row SUVs are the SANTA FE, SANTA FE Hybrid, and PALISADE. I highlighted the SANTA FE in the grid to start with.',
                      suggestions: ['ignored raw suggestion'],
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 280, completion_tokens: 80 },
      }),
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'which SUV has three rows?',
      ui_state: {
        ...baseUiState,
        current_page: '/us/en/suvs',
        active_filters: { body_style: 'SUVs' },
      },
    })

    expect(response.intent).toEqual({
      type: 'answer_and_highlight',
      vehicle_ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'],
      query: 'which SUV has three rows?',
    })
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
      highlight_vehicle_id: 'santa-fe-2026',
    })
  })

  it('preserves the current exact vehicle set for subjective follow-up recommendations', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  id: 'call_search',
                  type: 'function',
                  function: {
                    name: 'searchVehicles',
                    arguments: JSON.stringify({ body_style: 'SUVs', price_max: 40000 }),
                  },
                },
                {
                  id: 'call_knowledge',
                  type: 'function',
                  function: {
                    name: 'searchKnowledge',
                    arguments: JSON.stringify({
                      query: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
                    }),
                  },
                },
                {
                  id: 'call_update',
                  type: 'function',
                  function: {
                    name: 'update_vehicle_filters',
                    arguments: JSON.stringify({
                      filters: { body_style: 'SUVs', price_max: 40000 },
                    }),
                  },
                },
                {
                  id: 'call_highlight',
                  type: 'function',
                  function: {
                    name: 'highlight_vehicle',
                    arguments: JSON.stringify({ id: 'tucson-hybrid-2026' }),
                  },
                },
                {
                  id: 'call_final',
                  type: 'function',
                  function: {
                    name: 'submit_final_answer',
                    arguments: JSON.stringify({
                      intent: {
                        type: 'filter_and_recommend',
                        filters: { body_style: 'SUVs', price_max: 40000 },
                        vehicle_ids: ['santa-fe-hybrid-2026'],
                        query: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
                      },
                      response:
                        'I filtered to SUVs under $40k and highlighted the SANTA FE Hybrid because it best balances family comfort and mileage within the current set.',
                    }),
                  },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
        usage: { prompt_tokens: 320, completion_tokens: 95 },
      }),
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()
    const response = await executeToolCallingAgentTurn({
      ...baseRequest,
      prompt: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
      ui_state: {
        ...baseUiState,
        current_page: '/us/en/suvs',
        active_filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
      },
    })

    expect(searchVehiclesSql).toHaveBeenCalledWith(
      { body_style: 'SUVs', price_max: 40000, ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
      24,
    )
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['santa-fe-hybrid-2026'] },
    })
    expect(response.intent).toEqual({
      type: 'filter_and_recommend',
      filters: { body_style: 'SUVs', price_max: 40000 },
      vehicle_ids: ['santa-fe-hybrid-2026'],
      query: 'which SUV is best for a family of 5, comfort, good mileage, under $40k',
    })
    expect(response.response).toContain('SANTA FE Hybrid')
  })

  it('surfaces upstream planner transport failures with a stable planner-specific error', async () => {
    const fetchMock = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      throw new TypeError('fetch failed')
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { executeToolCallingAgentTurn } = await loadPlanner()

    await expect(
      executeToolCallingAgentTurn({
        ...baseRequest,
        prompt: 'Which SUVs are hybrid?',
        ui_state: {
          ...baseUiState,
          current_page: '/us/en/suvs',
          active_filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
        },
      }),
    ).rejects.toMatchObject({
      name: 'PlannerUpstreamError',
      message: 'Planner upstream request failed: fetch failed',
    })
  })
})