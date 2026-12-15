import { describe, expect, it } from 'vitest'
import { buildSpokenReply } from './spokenText.js'

describe('buildSpokenReply', () => {
  it('speaks the summary and top match instead of the on-screen list', () => {
    const content = [
      'Showing Hyundai SUVs under $40,000.',
      '',
      'As you see on the left side:',
      'Suggested vehicles',
      '',
      'Top match: 2027 VENUE starting at $20,850. Entry-point SUV for budget-conscious buyers.',
      '- VENUE · $20,850 · SUVs',
      '- KONA · $25,600 · SUVs',
      '- TUCSON · $29,700 · SUVs',
    ].join('\n')

    expect(buildSpokenReply(content)).toBe(
      'Showing Hyundai SUVs under $40,000. The top match is the 2027 Venue, starting at $20,850.',
    )
  })

  it('reads comparison differences naturally', () => {
    expect(
      buildSpokenReply(
        'Opening a comparison for VENUE and KONA. Key differences: KONA has more horsepower (147 hp vs 121 hp) and available AWD; VENUE has the lower starting price ($20,550 vs $25,500).',
      ),
    ).toBe(
      'Opening a comparison for Venue and Kona. Key differences: Kona has more horsepower (147 horsepower versus 121 horsepower) and available AWD; Venue has the lower starting price ($20,550 versus $25,500).',
    )
  })

  it('points to on-screen details for spec lists and fixes names and units', () => {
    const content = [
      'Comparing IONIQ 9 and SANTA FE with horsepower and torque highlighted.',
      '',
      '- Horsepower:',
      '  IONIQ 9: 422 hp',
      '  SANTA FE: 277 hp',
    ].join('\n')

    expect(buildSpokenReply(content)).toBe(
      "Comparing Ioniq 9 and Santa Fe with horsepower and torque highlighted. I've put the details on screen.",
    )
    expect(buildSpokenReply('The **TUCSON** has 178 lb-ft, AWD and 38.7 cu ft of cargo space.')).toBe(
      'The Tucson has 178 pound-feet, AWD and 38.7 cubic feet of cargo space.',
    )
  })

  it('keeps short replies whole and long replies to complete sentences', () => {
    expect(buildSpokenReply("You're welcome! Is there anything else I can help you find?")).toBe(
      "You're welcome! Is there anything else I can help you find?",
    )

    const long = Array.from({ length: 12 }, (_, index) => `Sentence number ${index + 1} about the Hyundai lineup.`).join(' ')
    const spoken = buildSpokenReply(long)
    expect(spoken.length).toBeLessThanOrEqual(450)
    expect(spoken.endsWith('.')).toBe(true)
  })
})
