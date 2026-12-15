import { describe, expect, it } from 'vitest'
import { vehicles } from '../data/hyundaiData'
import { buildAssistantReplyContent } from './assistantReply'

describe('buildAssistantReplyContent', () => {
  it('returns small-talk replies without a suggested vehicles list', () => {
    const content = buildAssistantReplyContent({
      responseText: 'Hello! How can I help you with your vehicle search today?',
      intent: { type: 'small_talk', query: 'hi' },
      uiAction: null,
      suggestionVehicles: vehicles.slice(0, 4),
      preferredCollection: undefined,
    })

    expect(content).toBe('Hello! How can I help you with your vehicle search today?')
  })

  it('keeps exact single-vehicle navigation replies focused on the matched vehicle', () => {
    const tucsonPhev = vehicles.find((vehicle) => vehicle.id === 'tucson-phev-2026')
    expect(tucsonPhev).toBeTruthy()

    const content = buildAssistantReplyContent({
      responseText: 'Opening the 2026 TUCSON Plug-in Hybrid — starting at $40,325, Plug-in hybrid SUV, seats 5.',
      intent: { type: 'view_vehicle_detail', vehicle_ids: ['tucson-phev-2026'] },
      uiAction: { type: 'navigate', url: '/vehicles/tucson-phev-2026' },
      suggestionVehicles: [
        tucsonPhev!,
        vehicles.find((vehicle) => vehicle.id === 'santa-fe-2026')!,
      ],
      preferredCollection: 'SUVs',
    })

    expect(content).toContain('TUCSON Plug-in Hybrid')
    expect(content).not.toContain('Top match:')
    expect(content).not.toContain('As you see on the left side:')
    expect(content).not.toContain('SANTA FE')
  })

  it('suppresses retrieval-driven top-match content when the intent already names specific vehicles', () => {
    const tucson = vehicles.find((vehicle) => vehicle.id === 'tucson-2026')
    expect(tucson).toBeTruthy()

    const content = buildAssistantReplyContent({
      responseText:
        'I filtered to SUVs under $40k and highlighted the TUCSON. For a family of 5, it looks like the best fit here.',
      intent: { type: 'filter_and_recommend', vehicle_ids: ['tucson-2026'] },
      uiAction: {
        type: 'update_vehicle_filters',
        filters: { body_style: 'SUVs', price_max: 40000 },
        highlight_vehicle_id: 'tucson-2026',
      },
      suggestionVehicles: [
        vehicles.find((vehicle) => vehicle.id === 'ioniq-5-2026')!,
        vehicles.find((vehicle) => vehicle.id === 'palisade-2026')!,
      ],
      preferredCollection: 'SUVs',
    })

    expect(content).toContain('highlighted the TUCSON')
    expect(content).not.toContain('Top match:')
    expect(content).not.toContain('IONIQ 5')
    expect(content).not.toContain('PALISADE')
  })

  it('suppresses the suggestion block for named factual vehicle-set answers', () => {
    const content = buildAssistantReplyContent({
      responseText:
        'Hyundai’s three-row SUVs are the SANTA FE, SANTA FE Hybrid, and PALISADE. I highlighted the SANTA FE in the grid to start with.',
      intent: {
        type: 'answer_and_highlight',
        vehicle_ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'],
      },
      uiAction: {
        type: 'update_vehicle_filters',
        filters: { ids: ['santa-fe-2026', 'santa-fe-hybrid-2026', 'palisade-2026'] },
        highlight_vehicle_id: 'santa-fe-2026',
      },
      suggestionVehicles: [
        vehicles.find((vehicle) => vehicle.id === 'santa-fe-2026')!,
        vehicles.find((vehicle) => vehicle.id === 'santa-fe-hybrid-2026')!,
        vehicles.find((vehicle) => vehicle.id === 'palisade-2026')!,
      ],
      preferredCollection: 'SUVs',
    })

    expect(content).toContain('SANTA FE Hybrid')
    expect(content).not.toContain('Top match:')
    expect(content).not.toContain('As you see on the left side:')
  })

  it('suppresses the suggestion block for compare intents that already resolve the exact vehicle set', () => {
    const content = buildAssistantReplyContent({
      responseText: 'Opening a comparison for TUCSON and SANTA FE.',
      intent: { type: 'compare_vehicles', vehicle_ids: ['tucson-2026', 'santa-fe-2026'] },
      uiAction: { type: 'compare_vehicles', vehicle_ids: ['tucson-2026', 'santa-fe-2026'] },
      suggestionVehicles: [
        vehicles.find((vehicle) => vehicle.id === 'tucson-2026')!,
        vehicles.find((vehicle) => vehicle.id === 'santa-fe-2026')!,
      ],
      preferredCollection: 'SUVs',
    })

    expect(content).toBe('Opening a comparison for TUCSON and SANTA FE.')
  })
})