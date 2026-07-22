import { describe, expect, it } from 'vitest'
import type { AgentTurnResponse, UIState } from '../../shared/agent.js'
import { finalizeAgentTurnResponse } from './finalizeTurnResponse.js'

const baseUiState: UIState = {
  current_page: '/us/en/suvs',
  current_component: 'VehicleGrid',
  active_filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
  selected_vehicle: null,
  visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
  scroll_position: 0,
  sort_option: 'featured',
  comparison_vehicle_ids: [],
  highlighted_vehicle_id: null,
  open_modal: null,
}

const baseResponse: AgentTurnResponse = {
  ok: true,
  conversation_id: 'conversation-test-1',
  intent: {
    type: 'sort_vehicles',
    query: 'Which one is the least expensive?',
    vehicle_ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'],
  },
  ui_action: {
    type: 'sort_vehicles',
    option: 'price-asc',
  },
  response: 'I sorted the SUVs by lowest price, so the least expensive option is now at the top.',
  suggestions: [],
  usage: null,
  tools_called: ['sort_vehicles'],
  retrieval: {
    sql_vehicle_ids: [],
    semantic_vehicle_ids: [],
  },
  validation: {
    status: 'passed',
    retries: 0,
    errors: [],
  },
}

describe('finalizeAgentTurnResponse', () => {
  it('preserves sort actions when the current grid already matches the resolved vehicle set', () => {
    const response = finalizeAgentTurnResponse(baseUiState, baseResponse)

    expect(response.ui_action).toEqual({
      type: 'sort_vehicles',
      option: 'price-asc',
    })
  })

  it('still upgrades named factual answers to ids filters when the current grid is broader', () => {
    const response = finalizeAgentTurnResponse(
      { ...baseUiState, active_filters: { body_style: 'SUVs' } },
      {
        ...baseResponse,
        intent: {
          type: 'answer_question',
          query: 'which SUV has three rows?',
        },
        ui_action: null,
        response: 'The Hyundai SUVs with three rows are SANTA FE, SANTA FE Hybrid, and PALISADE.',
      },
    )

    expect(response.intent.vehicle_ids).toEqual(['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'])
    expect(response.ui_action).toEqual({
      type: 'update_vehicle_filters',
      filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
    })
  })
})