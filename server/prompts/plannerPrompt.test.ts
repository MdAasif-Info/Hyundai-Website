import { describe, expect, it } from 'vitest'
import { buildPlannerSystemPrompt } from './plannerPrompt.js'

describe('buildPlannerSystemPrompt', () => {
  it('injects explicit category-button guidance for openai planner turns', () => {
    const prompt = buildPlannerSystemPrompt({
      uiState: {
        current_page: '/us/en',
        current_component: 'VehicleGrid',
        active_filters: {},
        selected_vehicle: null,
        visible_components: ['VehicleGrid', 'FilterBar', 'ChatPanel'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: [],
        highlighted_vehicle_id: null,
        open_modal: null,
      },
      toolMemory: null,
      availableActions: ['update_vehicle_filters', 'navigate'],
      inputSource: { type: 'category_button', category: 'Hybrid and EV' },
    })

    expect(prompt).toContain('The user selected the category "Hybrid and EV" via a UI button.')
    expect(prompt).toContain('Do NOT infer additional constraints such as fuel type')
    expect(prompt).toContain('A suggestions array with 2-5 short, natural follow-up prompts')
    expect(prompt).toContain('Use real model names from the result set when suggesting a comparison.')
    expect(prompt).toContain('always call compare_vehicles with those exact vehicle ids')
    expect(prompt).toContain('Never substitute update_vehicle_filters with an ids list')
    expect(prompt).toContain('named safety/SmartSense features like Blind-Spot View Monitor')
    expect(prompt).toContain('call searchVehicles(feature_query="Blind-Spot View Monitor")')
  })
})