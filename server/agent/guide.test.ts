import { describe, expect, it } from 'vitest'
import { vehicles } from '../../src/data/hyundaiData.ts'
import type { GuideState } from '../../shared/guide.js'
import { fuelOf, isGuideRequest, recommendFuels, runGuide, sanitizeGuideState, startGuide } from './guide.js'

const answer = (state: GuideState, questionId: GuideState['answers'][number]['questionId'], values: string[]): GuideState => ({
  ...state,
  answers: [...state.answers, { questionId, values }],
})

const suvsUnder50k = vehicles.filter((v) => v.collections.includes('SUVs') && v.msrp > 0 && v.msrp <= 50_000)

describe('isGuideRequest', () => {
  it.each([
    ['Guide Me - recommend me best suvs under $50,000', true],
    ['Can you help me choose a car?', true],
    ['Which SUV should I buy?', true],
    ['Suggest me some vehicles', true],
    ['can you suggest a car', true],
    ['What car should I buy?', true],
    ['Show me SUVs under $40k', false],
    ['Compare Tucson and Santa Fe', false],
  ])('%s', (prompt, expected) => {
    expect(isGuideRequest(prompt)).toBe(expected)
  })
})

describe('runGuide', () => {
  it('asks for the budget as a price range and filters by the chosen maximum', () => {
    const { guide } = startGuide('suggest me an SUV')
    const step = guide.step!
    const suvPrices = vehicles.filter((v) => v.collections.includes('SUVs') && v.msrp > 0).map((v) => v.msrp)

    expect(step.questionId).toBe('budget')
    expect(step.range).toEqual({ min: Math.min(...suvPrices), max: Math.max(...suvPrices), step: 500 })
    expect(step.options).toEqual([{ value: 'any', label: 'No limit' }])

    const next = runGuide(answer(guide.state, 'budget', ['32500']))
    expect(next.uiAction).toMatchObject({ type: 'update_vehicle_filters', filters: { body_style: 'SUVs', price_max: 32_500 } })
    expect(next.guide.match_count).toBe(suvPrices.filter((price) => price <= 32_500).length)
  })

  it('describes the recommended vehicle in the final answer', () => {
    let state = startGuide('guide me to an SUV under $30,000').guide.state
    for (let turn = 0; turn < 6; turn += 1) {
      const result = runGuide(state)
      if (!result.guide.step) {
        const top = vehicles.find((v) => v.id === result.guide.top_vehicle_id)!
        expect(result.response).toContain(`the ${top.year} ${top.model} is your best match.`)
        expect(result.response).toContain(`starts at $${top.msrp.toLocaleString()}`)
        return
      }
      const step = result.guide.step
      state = answer(state, step.questionId, [step.options[0].value === 'help' ? step.options[1].value : step.options[0].value])
    }
    throw new Error('guide did not finish')
  })

  it('starts from the prompt criteria, filters the grid and skips questions already answered', () => {
    const result = startGuide('Guide me: recommend the best SUVs under $50,000')

    expect(result.guide.state.seed).toEqual({ body_style: 'SUVs', price_max: 50_000 })
    expect(result.guide.step?.questionId).toBe('seats')
    expect(result.guide.step?.intro).toBe(`There are ${suvsUnder50k.length} models that fit your criteria for an SUV under $50,000.`)
    expect(result.guide.can_go_back).toBe(false)
    expect(result.uiAction).toEqual({
      type: 'update_vehicle_filters',
      filters: { body_style: 'SUVs', price_max: 50_000, ids: expect.arrayContaining(suvsUnder50k.map((v) => v.id)) },
    })
  })

  it('only offers options that keep at least one vehicle and narrow the set', () => {
    const { guide } = startGuide('recommend me an SUV')
    for (const option of guide.step?.options ?? []) {
      const next = runGuide(answer(guide.state, guide.step!.questionId, [option.value]))
      expect(next.guide.match_count).toBeGreaterThan(0)
    }
  })

  it('walks the "Help me decide" fuel path and preselects the recommendation', () => {
    let state = startGuide('guide me to an SUV under $50,000').guide.state
    state = answer(state, 'seats', ['5'])

    const fuel = runGuide(state)
    expect(fuel.guide.step).toMatchObject({ questionId: 'fuel', maxSelections: 3 })
    expect(fuel.guide.step?.options.map((o) => o.value)).toContain('help')

    const outlet = runGuide(answer(state, 'fuel', ['help']))
    expect(outlet.guide.step?.questionId).toBe('outlet')
    expect(outlet.guide.step?.help?.label).toBe('Learn about Outlet Types')

    state = answer(answer(state, 'fuel', ['help']), 'outlet', ['110v'])
    expect(runGuide(state).guide.step).toMatchObject({ questionId: 'commute', intro: "You selected '110 Volts' as your outlet type." })

    const recommended = runGuide(answer(state, 'commute', ['long']))
    expect(recommended.guide.step?.questionId).toBe('fuel')
    expect(recommended.guide.step?.intro).toMatch(/we recommend: (Plug-in Hybrid|Hybrid)/)
    expect(recommended.guide.step?.options.map((o) => o.value)).not.toContain('help')
    expect(recommended.guide.step?.preselected?.length).toBeGreaterThan(0)
  })

  it('goes back by dropping the last answer', () => {
    const start = startGuide('guide me to an SUV under $50,000')
    const afterSeats = runGuide(answer(start.guide.state, 'seats', ['7']))
    expect(afterSeats.guide.can_go_back).toBe(true)

    const back = runGuide({ ...afterSeats.guide.state, answers: afterSeats.guide.state.answers.slice(0, -1) })
    expect(back.guide.step?.questionId).toBe('seats')
    expect(back.guide.match_count).toBe(start.guide.match_count)
  })

  it('finishes with a highlighted recommendation and follow-up chips', () => {
    let state = startGuide('guide me to an SUV under $50,000').guide.state
    state = answer(state, 'seats', ['5'])
    state = answer(state, 'fuel', ['any'])
    state = answer(state, 'priority', ['value'])

    const done = runGuide(state)
    const cheapest = suvsUnder50k.filter((v) => (v.seating ?? 5) <= 5).sort((a, b) => a.msrp - b.msrp)[0]

    expect(done.guide.step).toBeNull()
    expect(done.guide.top_vehicle_id).toBe(cheapest.id)
    expect(done.guide.vehicle_ids).toEqual([cheapest.id])
    expect(done.uiAction).toMatchObject({ type: 'update_vehicle_filters', filters: { ids: [cheapest.id] }, highlight_vehicle_id: cheapest.id })
    expect(done.response).toContain(`the ${cheapest.year} ${cheapest.model} is your best match`)
    expect(done.suggestions).toContain('Guide me again')
  })

  it('ignores malformed client state', () => {
    expect(sanitizeGuideState({ seed: { body_style: 'Boats', price_max: -1 }, answers: [{ questionId: 'hack', values: [1] }, { questionId: 'seats', values: ['7'] }] })).toEqual({
      seed: {},
      answers: [{ questionId: 'seats', values: ['7'] }],
    })
    expect(sanitizeGuideState('nope')).toBeNull()
  })
})

describe('fuel helpers', () => {
  it('classifies powertrains and recommends by charging access', () => {
    expect(fuelOf(vehicles.find((v) => v.id === 'tucson-phev-2026')!)).toBe('phev')
    expect(fuelOf(vehicles.find((v) => v.id === 'ioniq-5-2026')!)).toBe('ev')
    expect(recommendFuels('none', 'short')).toEqual(['hybrid', 'gas'])
    expect(recommendFuels('240v', 'short')).toEqual(['ev', 'phev'])
  })
})
