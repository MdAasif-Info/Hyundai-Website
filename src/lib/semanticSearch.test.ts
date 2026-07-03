import { describe, expect, it } from 'vitest'
import { semanticSearch } from './semanticSearch'

describe('semanticSearch fallback constraints', () => {
  it('returns only SUVs for an SUV list request', () => {
    const hits = semanticSearch('Can you provide me with a list of SUVs')

    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((hit) => hit.vehicle.category === 'SUVs')).toBe(true)
  })

  it('never returns over-budget or non-electric vehicles for electric models under $40k', () => {
    const hits = semanticSearch('Show me electric models under $40k')

    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((hit) => hit.vehicle.msrp <= 40000)).toBe(true)
    expect(hits.every((hit) => hit.vehicle.powertrain.toLowerCase().includes('electric'))).toBe(true)
  })
})
