import type { GuideOption, GuideStep } from './guide.js'

/**
 * Voice support for the guided "quick questions" search:
 * - spokenGuideStep: reads a step aloud, options included;
 * - matchGuideAnswer: maps a spoken reply ("an SUV", "under 40k", "hybrid and electric") to option values.
 */

/** Options as they sound, e.g. "< 30 miles" -> "under 30 miles". */
export const spokenOptionLabel = (option: GuideOption) =>
  option.label
    .replace(/^<\s*/, 'under ')
    .replace(/^>\s*/, 'over ')
    .replace(/(\d+)\+/g, 'over $1')
    .replace(/(\d)\s*-\s*(\d)/g, '$1 to $2')
    // "Electric (EV)" -> "Electric": the abbreviation adds nothing when read aloud.
    .replace(/\s*\([A-Z]{2,5}\)/g, '')
    .replace(/\bEV\b/g, 'electric')

const listWithOr = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')}, or ${items.at(-1)}`

const formatDollars = (value: number) => `$${value.toLocaleString('en-US')}`

export const spokenGuideStep = (step: GuideStep) => {
  if (step.range) {
    return [
      step.intro,
      step.question,
      `Hyundai prices here range from ${formatDollars(step.range.min)} to ${formatDollars(step.range.max)}. Just tell me your maximum, for example ${formatDollars(Math.round((step.range.min + step.range.max) / 2 / 5000) * 5000)}, or say no limit.`,
    ]
      .filter(Boolean)
      .join(' ')
  }
  const isMulti = step.maxSelections !== undefined
  const choices = step.options.filter((option) => option.value !== 'help').map(spokenOptionLabel)
  const help = step.options.find((option) => option.value === 'help')
  const prompt = isMulti
    ? `You can pick up to ${step.maxSelections}: ${listWithOr(choices)}.${help ? ' Or say "help me decide".' : ''}`
    : `You can say ${listWithOr(choices)}.`
  return [step.intro, step.question, prompt].filter(Boolean).join(' ')
}

/** Spoken phrases per option value, beyond the option's own label. */
const SYNONYMS: Record<string, string[]> = {
  SUVs: ['suv', 'crossover'],
  Sedans: ['sedan'],
  Performance: ['performance', 'sporty', 'sports'],
  any: ['not sure', 'no limit', 'no preference', "doesn't matter", 'does not matter', 'any', 'either', 'skip', 'no budget'],
  help: ['help me decide', 'help me choose', 'not sure which', 'help'],
  gas: ['gas', 'gasoline', 'petrol'],
  hybrid: ['hybrid'],
  phev: ['plug-in', 'plug in', 'plugin'],
  ev: ['electric', 'ev', 'battery'],
  '110v': ['110', 'one ten', 'regular outlet', 'standard outlet'],
  '240v': ['240', 'two forty', 'level 2'],
  dcfc: ['fast charging', 'fast charger', 'dc fast', 'supercharger'],
  none: ['no access', 'none', "don't have", 'do not have', 'no outlet'],
  short: ['under 30', 'less than 30', 'short', 'below 30'],
  medium: ['30 to 250', 'between', 'medium', 'average'],
  long: ['over 250', 'more than 250', '250 plus', 'long'],
  value: ['price', 'cheap', 'affordable', 'budget', 'lowest', 'value', 'cost'],
  efficiency: ['efficient', 'efficiency', 'mpg', 'fuel economy', 'mileage', 'range'],
  performance: ['performance', 'power', 'fast', 'sporty'],
  space: ['space', 'room', 'roomy', 'big', 'largest', 'cargo'],
}

const normalize = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/[^a-z0-9'+\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `

/** "$40,000", "40k", "40 thousand" -> 40000 (numbers below 100 are kept as-is, e.g. seats). */
const spokenNumbers = (text: string) =>
  [...normalize(text).matchAll(/(\d+(?:\.\d+)?)\s*(k|thousand|grand)?\b/g)].map((match) =>
    match[2] ? Math.round(Number(match[1]) * 1000) : Number(match[1]),
  )

export type GuideVoiceIntent =
  | { kind: 'answer'; values: string[] }
  | { kind: 'back' }
  | { kind: 'cancel' }

export const matchGuideAnswer = (transcript: string, step: GuideStep): GuideVoiceIntent | null => {
  const text = normalize(transcript)
  if (/^ (go )?back( please)? $|previous question|go back/.test(text)) return { kind: 'back' }
  if (/^ (cancel|stop|never ?mind|quit|exit)( it| this| please)? $|cancel (the|this) (guide|questions?)/.test(text)) return { kind: 'cancel' }

  const options = step.options
  const matched = new Set<string>()

  // Price range: any spoken amount is the maximum (below the cheapest model means the cheapest).
  if (step.range) {
    const amount = spokenNumbers(transcript).find((value) => value >= 1000)
    if (amount !== undefined) {
      return amount >= step.range.max
        ? { kind: 'answer', values: ['any'] }
        : { kind: 'answer', values: [String(Math.max(step.range.min, Math.round(amount)))] }
    }
  }

  // Budget and seats are numbers: pick the option with the closest value.
  if (step.questionId === 'budget' || step.questionId === 'seats') {
    const numeric = options.filter((option) => /^\d+$/.test(option.value))
    const said = spokenNumbers(transcript).filter((value) => (step.questionId === 'seats' ? value <= 12 : value >= 1000))
    if (said.length > 0 && numeric.length > 0) {
      const target = said[0]
      const sorted = [...numeric].sort((a, b) => Number(a.value) - Number(b.value))
      // Budget is a cap: "under 40k" means the smallest option that still covers 40k.
      // Seats: the closest option.
      const pick =
        step.questionId === 'budget'
          ? sorted.find((option) => Number(option.value) >= target) ?? sorted[sorted.length - 1]
          : sorted.reduce((best, option) =>
              Math.abs(Number(option.value) - target) < Math.abs(Number(best.value) - target) ? option : best,
            )
      matched.add(pick.value)
    }
  }

  if (matched.size === 0) {
    // Longest phrases first; each match is removed so "plug-in hybrid" does not also match "hybrid".
    let remaining = text
    const phrases = options
      .flatMap((option) =>
        [option.label.toLowerCase(), ...(SYNONYMS[option.value] ?? [])].map((phrase) => ({ value: option.value, phrase: normalize(phrase).trim() })),
      )
      .filter((entry) => entry.phrase.length > 1)
      .sort((a, b) => b.phrase.length - a.phrase.length)
    for (const { value, phrase } of phrases) {
      const pattern = new RegExp(`(^|[^a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?(?=[^a-z0-9]|$)`)
      if (pattern.test(remaining)) {
        matched.add(value)
        remaining = remaining.replace(pattern, '$1 ')
      }
    }
  }

  const isMulti = step.maxSelections !== undefined
  // "Any" / "help" only count when nothing more specific was said.
  const specific = [...matched].filter((value) => value !== 'any' && value !== 'help')
  if (specific.length > 0) {
    if (!isMulti && specific.length > 1) return null
    return { kind: 'answer', values: isMulti ? specific.slice(0, step.maxSelections) : specific }
  }
  if (matched.has('help') && options.some((option) => option.value === 'help')) return { kind: 'answer', values: ['help'] }
  if (matched.has('any') && options.some((option) => option.value === 'any')) return { kind: 'answer', values: ['any'] }
  return null
}
