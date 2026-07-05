import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildFollowUpSuggestions, resolveSuggestionContext } from './followUpSuggestions.js'
import type { AgentTurnRequest } from '../../shared/agent.js'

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
      prompt: 'show me the Tucson Hybrid',
    })

    expect(fetchMock).not.toHaveBeenCalled()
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
})