import { describe, expect, it } from 'vitest'
import { vehicles } from '../data/hyundaiData'
import { buildAssistantReplyContent } from './assistantReply'

describe('buildAssistantReplyContent', () => {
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

  it('still renders the suggestion block for non-recommendation intents that happen to carry vehicle ids', () => {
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

    expect(content).toContain('Top match:')
    expect(content).toContain('TUCSON')
    expect(content).toContain('SANTA FE')
  })
})