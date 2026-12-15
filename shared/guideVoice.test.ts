import { describe, expect, it } from 'vitest'
import type { GuideStep } from './guide.js'
import { matchGuideAnswer, spokenGuideStep } from './guideVoice.js'

const body: GuideStep = {
  questionId: 'body',
  intro: 'There are 20 models that fit your criteria.',
  question: 'What type of vehicle are you looking for?',
  options: [
    { value: 'SUVs', label: 'SUV' },
    { value: 'Sedans', label: 'Sedan' },
    { value: 'Performance', label: 'Performance' },
    { value: 'any', label: 'Not sure' },
  ],
}

const budget: GuideStep = {
  questionId: 'budget',
  intro: '',
  question: "What's the most you'd like to spend?",
  options: [{ value: 'any', label: 'No limit' }],
  range: { min: 20550, max: 59900, step: 500 },
}

const fuel: GuideStep = {
  questionId: 'fuel',
  intro: '',
  question: 'Which fuel type are you looking for?',
  maxSelections: 3,
  options: [
    { value: 'gas', label: 'Gas' },
    { value: 'hybrid', label: 'Hybrid' },
    { value: 'phev', label: 'Plug-in Hybrid' },
    { value: 'ev', label: 'Electric (EV)' },
    { value: 'any', label: 'Any' },
    { value: 'help', label: 'Help me decide' },
  ],
}

const commute: GuideStep = {
  questionId: 'commute',
  intro: '',
  question: 'How long is your daily commute?',
  options: [
    { value: 'short', label: '< 30 miles' },
    { value: 'medium', label: '30 - 250 miles' },
    { value: 'long', label: '250+ miles' },
  ],
}

describe('spokenGuideStep', () => {
  it('reads the intro, question and options', () => {
    expect(spokenGuideStep(body)).toBe(
      'There are 20 models that fit your criteria. What type of vehicle are you looking for? You can say SUV, Sedan, Performance, or Not sure.',
    )
    expect(spokenGuideStep(budget)).toBe(
      "What's the most you'd like to spend? Hyundai prices here range from $20,550 to $59,900. Just tell me your maximum, for example $40,000, or say no limit.",
    )
    expect(spokenGuideStep(commute)).toContain('under 30 miles, 30 to 250 miles, or over 250 miles')
    expect(spokenGuideStep(fuel)).toContain('You can pick up to 3: Gas, Hybrid, Plug-in Hybrid, Electric, or Any. Or say "help me decide".')
  })
})

describe('matchGuideAnswer', () => {
  it.each([
    [body, "I'm looking for an SUV", ['SUVs']],
    [body, 'not sure yet', ['any']],
    [budget, 'under $40,000 please', ['40000']],
    [budget, 'around 45k', ['45000']],
    [budget, 'about 15 thousand', ['20550']],
    [budget, 'my budget is 100k', ['any']],
    [budget, "money doesn't matter", ['any']],
    [fuel, 'plug-in hybrid and electric', ['phev', 'ev']],
    [fuel, 'just hybrid', ['hybrid']],
    [fuel, 'help me decide', ['help']],
    [commute, 'less than 30 miles', ['short']],
  ])('maps "%s" to an answer', (step, transcript, values) => {
    expect(matchGuideAnswer(transcript, step as GuideStep)).toEqual({ kind: 'answer', values })
  })

  it('understands back and cancel, and returns null when nothing matches', () => {
    expect(matchGuideAnswer('go back', body)).toEqual({ kind: 'back' })
    expect(matchGuideAnswer('cancel', body)).toEqual({ kind: 'cancel' })
    expect(matchGuideAnswer('what is the weather', body)).toBeNull()
    expect(matchGuideAnswer('SUV or sedan', body)).toBeNull()
  })
})
