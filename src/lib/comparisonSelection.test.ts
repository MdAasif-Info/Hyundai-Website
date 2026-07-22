import { describe, expect, it } from 'vitest'
import {
  canOpenComparison,
  COMPARISON_MAX_SELECTION,
  COMPARISON_MIN_SELECTION,
  toggleComparisonSelection,
} from './comparisonSelection'

describe('comparisonSelection', () => {
  it('requires at least two vehicles before comparison can open', () => {
    expect(canOpenComparison([])).toBe(false)
    expect(canOpenComparison(['tucson-2026'])).toBe(false)
    expect(canOpenComparison(['tucson-2026', 'santa-fe-2026'])).toBe(true)
    expect(COMPARISON_MIN_SELECTION).toBe(2)
  })

  it('blocks a fourth selection instead of replacing an existing vehicle', () => {
    const result = toggleComparisonSelection(
      ['tucson-2026', 'santa-fe-2026', 'palisade-2026'],
      'kona-2026',
    )

    expect(result.blocked).toBe(true)
    expect(result.vehicleIds).toEqual(['tucson-2026', 'santa-fe-2026', 'palisade-2026'])
    expect(result.message).toBe('You can compare up to 3 vehicles')
    expect(COMPARISON_MAX_SELECTION).toBe(3)
  })

  it('removes an already-selected vehicle when toggled again', () => {
    const result = toggleComparisonSelection(['tucson-2026', 'santa-fe-2026'], 'tucson-2026')

    expect(result.blocked).toBe(false)
    expect(result.vehicleIds).toEqual(['santa-fe-2026'])
    expect(result.message).toBeNull()
  })
})