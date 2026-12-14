import { describe, expect, it } from 'vitest'
import { detectPriceMax, detectSeatRange } from './catalog.js'

describe('detectSeatRange', () => {
  it.each([
    ['which cars have only 5 seats', { min: 5, max: 5 }],
    ['exactly 7 seats', { min: 7, max: 7 }],
    ['cars with 5 seats', { min: 5, max: 5 }],
    ['which cars have 7 seater', { min: 7 }],
    ['at least 7 seats', { min: 7 }],
    ['7+ seats', { min: 7 }],
    ['8 seats or more', { min: 8 }],
    ['more than 5 seats', { min: 6 }],
    ['up to 5 seats', { max: 5 }],
    ['7 seats or fewer', { max: 7 }],
    ['less than 7 seats', { max: 6 }],
    ['under 7 seats', { max: 6 }],
    ['SUV with three rows', { min: 7 }],
    ['Show me SUVs under $40k', undefined],
  ])('%s', (prompt, expected) => {
    expect(detectSeatRange(prompt)).toEqual(expected)
  })

  it('does not read a seat count as a price', () => {
    expect(detectPriceMax('cars under 7 seats')).toBeUndefined()
    expect(detectPriceMax('SUVs under $35k with 7 seats')).toBe(35_000)
    expect(detectPriceMax('under $50,000')).toBe(50_000)
  })
})
