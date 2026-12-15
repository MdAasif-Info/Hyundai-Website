import type { Vehicle } from '../../src/data/hyundaiData.ts'
import type { FilterState, UIAction } from '../../shared/agent.js'
import type {
  GuideAnswer,
  GuideFuel,
  GuideOption,
  GuideQuestionId,
  GuideSeed,
  GuideState,
  GuideStep,
  GuideTurn,
} from '../../shared/guide.js'
import { describeOffer, formatUsd, headlineOffer } from '../../shared/offers.js'
import { getCatalogVehicles } from '../catalogStore.js'
import { detectCategory, detectFuel, detectPriceMax } from './catalog.js'

/**
 * Guided "quick questions" search. Deterministic and stateless: the full answer list
 * comes with every request, so Back is simply "drop the last answer". Every question
 * only offers options that still match at least one vehicle, so the grid never empties.
 */

const GUIDE_PATTERN =
  /\b(guide me|help me (choose|decide|pick|find|buy)|recommend|suggest|what (car|suv|sedan|vehicle|hyundai) should i (buy|get|choose)|which (one|car|suv|sedan|vehicle|hyundai) should i (buy|get|choose)|not sure (what|which))\b/i

export const isGuideRequest = (prompt: string) => GUIDE_PATTERN.test(prompt)

// ---- Vehicle attributes ----------------------------------------------------

export const fuelOf = (vehicle: Vehicle): GuideFuel => {
  const text = `${vehicle.model} ${vehicle.powertrain}`.toLowerCase()
  if (/plug-in|phev/.test(text)) return 'phev'
  if (/hybrid|\bhev\b/.test(text)) return 'hybrid'
  if (/electric|ioniq|\bev\b/.test(text)) return 'ev'
  return 'gas'
}

const seatsOf = (vehicle: Vehicle) => vehicle.seating ?? 5

const combinedMpg = (vehicle: Vehicle) => {
  const match = vehicle.mpg?.match(/(\d+)\s*Combined/i)
  return match ? Number(match[1]) : 0
}

const fuelLabels: Record<GuideFuel, string> = { gas: 'Gasoline', hybrid: 'Hybrid', phev: 'Plug-in Hybrid', ev: 'Electric (EV)' }
const fuelWords: Record<GuideFuel, string> = { gas: 'gas', hybrid: 'hybrid', phev: 'plug-in hybrid', ev: 'electric' }

// ---- Reading answers ---------------------------------------------------------

const lastAnswer = (answers: GuideAnswer[], id: GuideQuestionId) => [...answers].reverse().find((answer) => answer.questionId === id)

type Criteria = {
  bodyStyle?: string
  priceMax?: number
  seats?: number
  fuels?: GuideFuel[]
  fuelHelpRequested: boolean
}

const readCriteria = (state: GuideState): Criteria => {
  const body = lastAnswer(state.answers, 'body')?.values[0]
  const budget = lastAnswer(state.answers, 'budget')?.values[0]
  const seats = lastAnswer(state.answers, 'seats')?.values[0]
  const fuelValues = lastAnswer(state.answers, 'fuel')?.values ?? []
  const pickedFuels = fuelValues.filter((value): value is GuideFuel => value in fuelLabels)

  return {
    bodyStyle: state.seed.body_style ?? (body && body !== 'any' ? body : undefined),
    priceMax: state.seed.price_max ?? (budget && budget !== 'any' && Number.isFinite(Number(budget)) ? Number(budget) : undefined),
    seats: seats ? Number(seats) : undefined,
    fuels: state.seed.fuels ?? (pickedFuels.length > 0 ? pickedFuels : undefined),
    fuelHelpRequested: fuelValues.includes('help'),
  }
}

const seatsMatch = (vehicle: Vehicle, seats: number) => (seats <= 5 ? seatsOf(vehicle) <= 5 : seatsOf(vehicle) >= seats)

const applyCriteria = (vehicles: Vehicle[], criteria: Partial<Criteria>) =>
  vehicles.filter(
    (vehicle) =>
      (!criteria.bodyStyle || vehicle.collections.includes(criteria.bodyStyle as Vehicle['category'])) &&
      (criteria.priceMax === undefined || vehicle.msrp <= criteria.priceMax) &&
      (criteria.seats === undefined || seatsMatch(vehicle, criteria.seats)) &&
      (!criteria.fuels || criteria.fuels.includes(fuelOf(vehicle))),
  )

const guideVehicles = () => getCatalogVehicles().filter((vehicle) => vehicle.category !== 'Future Vehicles' && vehicle.msrp > 0)

// ---- Copy ----------------------------------------------------------------------

const bodyNoun: Record<string, string> = {
  SUVs: 'SUV',
  Sedans: 'sedan',
  Performance: 'performance model',
  'Hybrid and EV': 'electrified vehicle',
}

const describeCriteria = (criteria: Criteria) => {
  const words = [
    criteria.seats ? `${criteria.seats}-seat` : '',
    criteria.fuels && criteria.fuels.length < 4 ? criteria.fuels.map((fuel) => fuelWords[fuel]).join(' or ') : '',
    criteria.bodyStyle ? bodyNoun[criteria.bodyStyle] ?? 'vehicle' : 'vehicle',
    criteria.priceMax !== undefined ? `under ${formatUsd(criteria.priceMax)}` : '',
  ].filter(Boolean)
  const phrase = words.join(' ')
  // "an SUV", "an 8-seat …", "an electric …"; otherwise "a".
  return `${/^(suv|[aeiou]|8|11|18)/i.test(phrase) ? 'an' : 'a'} ${phrase}`
}

const countSentence = (count: number, criteria: Criteria) => {
  const hasCriteria = Boolean(criteria.bodyStyle || criteria.priceMax !== undefined || criteria.seats || criteria.fuels)
  if (!hasCriteria) return `There are ${count} models in the current Hyundai lineup.`
  return count === 1
    ? `There is 1 model that fits your criteria for ${describeCriteria(criteria)}.`
    : `There are ${count} models that fit your criteria for ${describeCriteria(criteria)}.`
}

const OUTLET_HELP =
  'Level 1 charging uses a standard 120V outlet: the easiest option, but it takes much longer. Level 2 uses a 240V outlet ' +
  '(like a dryer outlet) and usually needs a home charger installed. DC fast charging is found at public stations and can ' +
  'charge many EVs from 10% to 80% in well under an hour, depending on the model.'

const COMMUTE_HELP =
  'Plug-in hybrids cover short daily trips on electricity and switch to gas for longer drives. Full EVs suit most daily ' +
  'driving if you can charge regularly. Hybrids never need plugging in and are the easiest choice for long distances.'

const outletOptions: GuideOption[] = [
  { value: '110v', label: '110 Volts' },
  { value: '240v', label: '240 Volts' },
  { value: 'dcfc', label: 'DC Fast Charge' },
  { value: 'none', label: 'No Access' },
]

const commuteOptions: GuideOption[] = [
  { value: 'short', label: '< 30 miles' },
  { value: 'medium', label: '30 - 250 miles' },
  { value: 'long', label: '250+ miles' },
]

const priorityOptions: GuideOption[] = [
  { value: 'value', label: 'Lowest price' },
  { value: 'efficiency', label: 'Fuel efficiency' },
  { value: 'performance', label: 'Performance' },
  { value: 'space', label: 'Most space' },
]

const labelOf = (options: GuideOption[], value: string | undefined) => options.find((option) => option.value === value)?.label ?? value ?? ''

/** Fuel types we suggest after "Help me decide", based on charging access and daily driving. */
export const recommendFuels = (outlet: string | undefined, commute: string | undefined): GuideFuel[] => {
  if (outlet === 'none') return ['hybrid', 'gas']
  if (outlet === '110v') return ['phev', 'hybrid']
  return commute === 'long' ? ['phev', 'hybrid'] : ['ev', 'phev']
}

// ---- Questions -----------------------------------------------------------------

/** Keeps options that match at least one vehicle and narrows the set; null when asking would not help. */
const narrowingOptions = (current: Vehicle[], options: Array<GuideOption & { match: (vehicles: Vehicle[]) => Vehicle[] }>) => {
  const useful = options.filter((option) => {
    const count = option.match(current).length
    return count > 0 && count < current.length
  })
  return useful.length > 0 ? useful.map(({ value, label }) => ({ value, label })) : null
}

const bodyQuestion = (current: Vehicle[], intro: string): GuideStep | null => {
  const options = narrowingOptions(current, [
    { value: 'SUVs', label: 'SUV', match: (v) => applyCriteria(v, { bodyStyle: 'SUVs' }) },
    { value: 'Sedans', label: 'Sedan', match: (v) => applyCriteria(v, { bodyStyle: 'Sedans' }) },
    { value: 'Performance', label: 'Performance', match: (v) => applyCriteria(v, { bodyStyle: 'Performance' }) },
  ])
  return options
    ? { questionId: 'body', intro, question: 'What type of vehicle are you looking for?', options: [...options, { value: 'any', label: 'Not sure' }] }
    : null
}

const budgetQuestion = (current: Vehicle[], intro: string): GuideStep | null => {
  const prices = current.map((vehicle) => vehicle.msrp).filter((price) => price > 0)
  if (prices.length < 2) return null
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  if (min === max) return null
  // A price slider (chat) or a spoken amount (voice) instead of fixed brackets.
  return {
    questionId: 'budget',
    intro,
    question: "What's the most you'd like to spend?",
    options: [{ value: 'any', label: 'No limit' }],
    range: { min, max, step: 500 },
  }
}

const seatsQuestion = (current: Vehicle[], intro: string): GuideStep | null => {
  const options = narrowingOptions(
    current,
    [5, 7, 8].map((seats) => ({ value: String(seats), label: `Up to ${seats} Seats`, match: (v: Vehicle[]) => applyCriteria(v, { seats }) })),
  )
  return options ? { questionId: 'seats', intro, question: 'How many seats would you like in your next vehicle?', options } : null
}

const availableFuels = (current: Vehicle[]) =>
  (['gas', 'hybrid', 'phev', 'ev'] as GuideFuel[]).filter((fuel) => current.some((vehicle) => fuelOf(vehicle) === fuel))

const fuelQuestion = (current: Vehicle[], intro: string, recommended?: GuideFuel[]): GuideStep | null => {
  const fuels = availableFuels(current)
  if (fuels.length < 2) return null
  const options: GuideOption[] = [...fuels.map((fuel) => ({ value: fuel, label: fuelLabels[fuel] })), { value: 'any', label: 'Any' }]
  if (!recommended) options.push({ value: 'help', label: 'Help me decide' })
  const preselected = recommended?.filter((fuel) => fuels.includes(fuel))
  return {
    questionId: 'fuel',
    intro,
    question: recommended ? 'Continuing with your selection, which fuel type are you looking for?' : 'Which fuel type are you looking for?',
    options,
    maxSelections: 3,
    ...(preselected && preselected.length > 0 ? { preselected } : {}),
  }
}

// ---- Ranking and the final answer -------------------------------------------

const fuelScore: Record<GuideFuel, number> = { ev: 3, phev: 2, hybrid: 1, gas: 0 }

export const rankVehicles = (vehicles: Vehicle[], priority: string | undefined) => {
  const byPrice = (left: Vehicle, right: Vehicle) => left.msrp - right.msrp
  const sorters: Record<string, (left: Vehicle, right: Vehicle) => number> = {
    value: byPrice,
    efficiency: (l, r) => fuelScore[fuelOf(r)] - fuelScore[fuelOf(l)] || combinedMpg(r) - combinedMpg(l) || byPrice(l, r),
    performance: (l, r) => (r.horsepower ?? 0) - (l.horsepower ?? 0) || byPrice(l, r),
    space: (l, r) => seatsOf(r) - seatsOf(l) || byPrice(l, r),
  }
  return [...vehicles].sort(sorters[priority ?? 'value'] ?? byPrice)
}

const joinWithAnd = (items: string[]) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/** A few spoken-friendly details about the recommended vehicle. */
const vehicleDetails = (vehicle: Vehicle) => {
  const specs = [
    `starts at ${formatUsd(vehicle.msrp)}`,
    vehicle.seating ? `seats ${vehicle.seating}` : '',
    vehicle.horsepower ? `makes ${vehicle.horsepower} hp` : '',
    vehicle.mpg ? `is rated ${vehicle.mpg.replace(/\.$/, '')}` : '',
  ].filter(Boolean)
  const blurb = vehicle.blurb ? `${vehicle.blurb.trim().replace(/\.?$/, '.')} ` : ''
  const drivetrain = vehicle.drivetrain ? ` Drivetrain: ${vehicle.drivetrain}.` : ''
  const safety = vehicle.safetyFeatures?.length
    ? ` It comes with ${vehicle.safetyFeatures.length} Hyundai SmartSense safety features.`
    : ''
  return `${blurb}It ${joinWithAnd(specs)}.${drivetrain}${safety}`
}

// ---- Public API ------------------------------------------------------------------

export type GuideResult = {
  guide: GuideTurn
  uiAction: UIAction
  response: string
  suggestions: string[]
}

export const seedFromPrompt = (prompt: string): GuideSeed => {
  const bodyStyle = detectCategory(prompt)
  const priceMax = detectPriceMax(prompt)
  const fuel = detectFuel(prompt)
  return {
    ...(bodyStyle && bodyStyle !== 'Future Vehicles' ? { body_style: bodyStyle } : {}),
    ...(priceMax !== undefined ? { price_max: priceMax } : {}),
    ...(fuel === 'Electric' ? { fuels: ['ev' as const] } : fuel === 'Hybrid' ? { fuels: ['hybrid' as const, 'phev' as const] } : {}),
  }
}

const knownQuestions = new Set<GuideQuestionId>(['body', 'budget', 'seats', 'fuel', 'outlet', 'commute', 'priority'])

/** Drops malformed answers sent by the client. */
export const sanitizeGuideState = (value: unknown): GuideState | null => {
  if (!value || typeof value !== 'object') return null
  const raw = value as { seed?: Record<string, unknown>; answers?: unknown }
  const seed = raw.seed ?? {}
  const answers = Array.isArray(raw.answers)
    ? raw.answers
        .filter((answer): answer is GuideAnswer =>
          Boolean(answer) &&
          typeof answer === 'object' &&
          knownQuestions.has((answer as GuideAnswer).questionId) &&
          Array.isArray((answer as GuideAnswer).values) &&
          (answer as GuideAnswer).values.every((item) => typeof item === 'string'),
        )
        .slice(0, 20)
    : []
  const fuels = Array.isArray(seed.fuels) ? seed.fuels.filter((fuel): fuel is GuideFuel => typeof fuel === 'string' && fuel in fuelLabels) : []
  return {
    seed: {
      ...(typeof seed.body_style === 'string' && seed.body_style in bodyNoun ? { body_style: seed.body_style } : {}),
      ...(typeof seed.price_max === 'number' && seed.price_max > 0 ? { price_max: seed.price_max } : {}),
      ...(fuels.length > 0 ? { fuels } : {}),
    },
    answers,
  }
}

export const runGuide = (state: GuideState): GuideResult => {
  const criteria = readCriteria(state)
  const current = applyCriteria(guideVehicles(), criteria)
  // An answer that matches nothing (stale client data) is ignored rather than emptying the grid.
  const matches = current.length > 0 ? current : guideVehicles()
  const intro = countSentence(matches.length, criteria)
  const answered = (id: GuideQuestionId) => Boolean(lastAnswer(state.answers, id))
  const outlet = lastAnswer(state.answers, 'outlet')?.values[0]
  const commute = lastAnswer(state.answers, 'commute')?.values[0]

  let step: GuideStep | null = null
  if (!criteria.bodyStyle && !answered('body')) step = bodyQuestion(matches, intro)
  if (!step && criteria.priceMax === undefined && !answered('budget')) step = budgetQuestion(matches, intro)
  if (!step && !answered('seats')) step = seatsQuestion(matches, intro)

  if (!step && !criteria.fuels && !(answered('fuel') && !criteria.fuelHelpRequested)) {
    if (!criteria.fuelHelpRequested) {
      step = fuelQuestion(matches, intro)
    } else if (!outlet) {
      step = {
        questionId: 'outlet',
        intro: "Let's start with a few questions to get a feel for the best option for you, including going electric.",
        question: 'Which of the following types of outlets do you have access to at home or work?',
        options: outletOptions,
        help: { label: 'Learn about Outlet Types', text: OUTLET_HELP },
      }
    } else if (!commute) {
      step = {
        questionId: 'commute',
        intro: `You selected '${labelOf(outletOptions, outlet)}' as your outlet type.`,
        question: 'How long is your daily commute? This determines how much driving range you will need.',
        options: commuteOptions,
        help: { label: 'Learn about Driving Range', text: COMMUTE_HELP },
      }
    } else {
      const recommended = recommendFuels(outlet, commute).filter((fuel) => availableFuels(matches).includes(fuel))
      const recommendation = recommended.length > 0 ? recommended.map((fuel) => fuelLabels[fuel]).join(' or ') : 'any fuel type'
      step = fuelQuestion(
        matches,
        `Based on your ${labelOf(outletOptions, outlet)} access and ${labelOf(commuteOptions, commute)} daily drive, we recommend: ${recommendation}.`,
        recommended.length > 0 ? recommended : availableFuels(matches),
      )
    }
  }

  if (!step && matches.length > 1 && !answered('priority')) {
    step = { questionId: 'priority', intro, question: 'What matters most to you?', options: priorityOptions }
  }

  const filters: FilterState = {
    ...(criteria.bodyStyle ? { body_style: criteria.bodyStyle } : {}),
    ...(criteria.priceMax !== undefined ? { price_max: criteria.priceMax } : {}),
    ids: matches.map((vehicle) => vehicle.id),
  }

  const base = { state, match_count: matches.length, can_go_back: state.answers.length > 0 }

  if (step) {
    return {
      guide: { ...base, step, vehicle_ids: filters.ids ?? [] },
      uiAction: { type: 'update_vehicle_filters', filters },
      response: state.answers.length === 0 ? "Let's find the right Hyundai for you. Just a few quick questions." : step.intro,
      suggestions: [],
    }
  }

  const ranked = rankVehicles(matches, lastAnswer(state.answers, 'priority')?.values[0])
  const [top, second] = ranked
  const offer = headlineOffer(top.offers)
  const others = ranked.length - 1
  const response = [
    `Based on your answers, the ${top.year} ${top.model} is your best match. ${vehicleDetails(top)}`,
    offer ? `Current offer: ${describeOffer(offer)}.` : '',
    others > 0 ? `${others} other model${others === 1 ? ' also fits' : 's also fit'} your criteria; ask me to compare them anytime.` : '',
  ]
    .filter(Boolean)
    .join(' ')

  return {
    guide: { ...base, step: null, vehicle_ids: [top.id], top_vehicle_id: top.id },
    // The grid shows only the recommended vehicle.
    uiAction: { type: 'update_vehicle_filters', filters: { ...filters, ids: [top.id] }, highlight_vehicle_id: top.id },
    response,
    suggestions: [
      `Show me the ${top.model}`,
      ...(second ? [`Compare ${top.model} and ${second.model}`] : []),
      `Any deals on the ${top.model}?`,
      'Guide me again',
    ],
  }
}

export const startGuide = (prompt: string) => runGuide({ seed: seedFromPrompt(prompt), answers: [] })
