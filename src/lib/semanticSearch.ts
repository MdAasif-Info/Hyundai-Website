import { getVehicles as getCatalogVehicles } from './vehicleCatalog'
import type { Vehicle } from '../data/hyundaiData'

export type SearchHit = {
  vehicle: Vehicle
  score: number
  reasons: string[]
}

const synonyms: Record<string, string[]> = {
  electric: ['ev', 'battery', 'ioniq'],
  suv: ['crossover', 'family', 'utility'],
  hybrid: ['electrified', 'hev', 'plug-in', 'phev'],
  performance: ['fast', 'sport', 'track', 'n'],
  sedan: ['car', 'commuter'],
}

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ')

const tokenize = (value: string) =>
  normalize(value)
    .split(/\s+/)
    .filter(Boolean)

const stopWords = new Set(['a', 'an', 'the', 'me', 'with', 'for', 'to', 'of', 'and', 'can', 'you', 'provide', 'list'])

const classifyCategory = (query: string) => {
  if (/suv|suvs|crossover|utility/i.test(query)) {
    return 'SUVs'
  }
  if (/sedan|sedans/i.test(query)) {
    return 'Sedans'
  }
  if (/performance|sport|track|n\b/i.test(query)) {
    return 'Performance'
  }
  if (/hybrid and ev/i.test(query)) {
    return 'Hybrid and EV'
  }
  if (/future|concept/i.test(query)) {
    return 'Future Vehicles'
  }

  return undefined
}

const classifyFuel = (query: string) => {
  if (/electric|ev|battery/i.test(query)) {
    return 'electric'
  }
  if (/hybrid|plug-in|phev/i.test(query)) {
    return 'hybrid'
  }
  if (/gas|gasoline/i.test(query)) {
    return 'gas'
  }

  return undefined
}

const buildDocument = (vehicle: Vehicle) =>
  [vehicle.model, vehicle.category, vehicle.powertrain, vehicle.blurb, vehicle.year].join(' ')

const matchesStructuredConstraints = (vehicle: Vehicle, query: string, budget: number | undefined) => {
  const category = classifyCategory(query)
  if (category && vehicle.category !== category) {
    return false
  }

  const fuel = classifyFuel(query)
  if (fuel && !vehicle.powertrain.toLowerCase().includes(fuel)) {
    return false
  }

  if (budget !== undefined && vehicle.msrp > budget) {
    return false
  }

  return true
}

const scoreBudget = (vehicle: Vehicle, budget: number | undefined, reasons: string[]) => {
  if (budget === undefined || vehicle.msrp <= 0) {
    return 0
  }

  const difference = budget - vehicle.msrp
  if (difference < 0) {
    return -4
  }

  reasons.push(`Within budget under $${budget.toLocaleString()}`)
  return 5 + Math.max(0, 3 - difference / 5000)
}

const scoreIntentMatches = (query: string, vehicle: Vehicle, reasons: string[]) => {
  let score = 0

  if (/build|configure|custom/i.test(query)) {
    score += 1.5
    reasons.push('Available through build flow')
  }

  if (/cheap|budget|affordable|entry/i.test(query) && vehicle.msrp < 30000) {
    score += 3
    reasons.push('Lower entry MSRP')
  }

  if (/family|three[- ]row|space/i.test(query) && /SUV/.test(vehicle.powertrain)) {
    score += 2
    reasons.push('SUV body style aligns with space-focused search')
  }

  return score
}

const scoreTokenMatches = (tokens: string[], doc: string, reasons: string[]) => {
  let score = 0
  const docTokens = new Set(tokenize(doc))

  for (const token of tokens) {
    if (token.length < 2 || stopWords.has(token)) {
      continue
    }

    if (docTokens.has(token)) {
      score += 3
      reasons.push(`Matches ${token}`)
    }

    for (const [root, variants] of Object.entries(synonyms)) {
      if (token === root || variants.includes(token)) {
        if (doc.includes(root) || variants.some((variant) => doc.includes(variant))) {
          score += 2
          reasons.push(`Related to ${root}`)
        }
      }
    }
  }

  return score
}

const parseBudgetValue = (rawValue: string, suffix: string | undefined) => {
  const baseValue = Number(rawValue.replaceAll(',', ''))
  if (!Number.isFinite(baseValue)) {
    return undefined
  }

  return suffix?.toLowerCase() === 'k' ? baseValue * 1000 : baseValue
}

const extractMaxBudget = (query: string) => {
  const underMatch = /under\s*\$?\s*([\d,]+)\s*([kK]?)/i.exec(query)
  if (underMatch) {
    return parseBudgetValue(underMatch[1], underMatch[2])
  }

  const maxMatch = /max(?:imum)?\s*\$?\s*([\d,]+)\s*([kK]?)/i.exec(query)
  if (maxMatch) {
    return parseBudgetValue(maxMatch[1], maxMatch[2])
  }

  return undefined
}

export const semanticSearch = (query: string): SearchHit[] => {
  const tokens = tokenize(query)
  const budget = extractMaxBudget(query)

  const hits = getCatalogVehicles()
    .map((vehicle) => {
      if (!matchesStructuredConstraints(vehicle, query, budget)) {
        return { vehicle, score: Number.NEGATIVE_INFINITY, reasons: [] }
      }

      const doc = normalize(buildDocument(vehicle))
      const reasons: string[] = []
      const score =
        scoreTokenMatches(tokens, doc, reasons) +
        scoreBudget(vehicle, budget, reasons) +
        scoreIntentMatches(query, vehicle, reasons)

      return { vehicle, score, reasons: [...new Set(reasons)] }
    })
    .filter((hit) => hit.score > 0)
    .sort((left, right) => right.score - left.score)

  return hits.slice(0, 4)
}

export const composeChatAnswer = (query: string) => {
  const hits = semanticSearch(query)

  if (hits.length === 0) {
    return {
      summary:
        'I could not find a strong match in the extracted vehicle set yet. Try asking by body style, price, or powertrain.',
      hits,
    }
  }

  const lead = hits[0].vehicle
  const summary = `Top match: ${lead.year} ${lead.model} starting at $${lead.msrp.toLocaleString()}. ${lead.blurb}`

  return { summary, hits }
}
