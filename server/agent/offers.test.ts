import { describe, expect, it } from 'vitest'
import { detectOfferQuery } from './offers.js'

describe('detectOfferQuery', () => {
  it.each([
    ['can you show me cars with 0% APR for 60 mo', { offerType: 'finance', aprMax: 0, termMonths: 60 }],
    ['show me cars with max savings', { offerType: 'cash', rank: 'max_savings' }],
    ['which car saves the most money', { offerType: 'cash', rank: 'max_savings' }],
    ['where can I save the most?', { offerType: 'cash', rank: 'max_savings' }],
    ['lease deals under $300/mo', { offerType: 'lease', monthlyMax: 300 }],
    ['cheapest 36-month lease', { offerType: 'lease', termMonths: 36, rank: 'lowest_payment' }],
    ['lowest APR on an SUV', { offerType: 'finance', rank: 'lowest_apr' }],
    ['any cash back on the Kona?', { offerType: 'cash' }],
    ['What hybrid advantages does TUCSON Hybrid offer?', null],
    ['Show me SUVs under $35k', null],
  ])('%s', (prompt, expected) => {
    expect(detectOfferQuery(prompt)).toEqual(expected)
  })
})
