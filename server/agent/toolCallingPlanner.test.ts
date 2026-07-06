import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildFollowUpSuggestions, resolveSuggestionContext } from './followUpSuggestions.js'
import type { AgentTurnRequest } from '../../shared/agent.js'
import { searchVehicles, searchVehiclesSql } from '../storage.js'

vi.mock('../storage.js', () => ({
  searchVehicles: vi.fn(),
  searchVehiclesSql: vi.fn(),
}))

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
        ...baseRequest.ui_state,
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
        ...baseRequest.ui_state,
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
          ...baseRequest.ui_state,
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