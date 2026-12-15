// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GuideTurn } from '../../shared/guide'
import { GuideCard } from './GuideCard'

const budgetTurn: GuideTurn = {
  state: { seed: {}, answers: [] },
  step: {
    questionId: 'budget',
    intro: 'There are 14 models that fit your criteria for an SUV.',
    question: "What's the most you'd like to spend?",
    options: [{ value: 'any', label: 'No limit' }],
    range: { min: 20550, max: 59900, step: 500 },
  },
  match_count: 14,
  vehicle_ids: [],
  can_go_back: true,
}

afterEach(cleanup)

describe('GuideCard price range', () => {
  it('lets the user pick a maximum price with a slider', () => {
    const onAnswer = vi.fn()
    render(<GuideCard guide={budgetTurn} disabled={false} onAnswer={onAnswer} onBack={vi.fn()} onCancel={vi.fn()} />)

    const slider = screen.getByRole('slider', { name: 'Maximum price' }) as HTMLInputElement
    expect(slider.min).toBe('20550')
    expect(slider.max).toBe('59900')
    expect(slider.value).toBe('59900')

    fireEvent.change(slider, { target: { value: '35050' } })
    expect(screen.getByText('$35,050')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Show vehicles' }))
    expect(onAnswer).toHaveBeenCalledWith(['35050'], ['Up to $35,050'])
  })

  it('offers "No limit"', () => {
    const onAnswer = vi.fn()
    render(<GuideCard guide={budgetTurn} disabled={false} onAnswer={onAnswer} onBack={vi.fn()} onCancel={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'No limit' }))
    expect(onAnswer).toHaveBeenCalledWith(['any'], ['No limit'])
  })
})
