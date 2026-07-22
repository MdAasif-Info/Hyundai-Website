import type { SessionEvent, SessionSummaryExtract } from '../../shared/sessionEvents.js'
import { isWithinSessionTtl } from '../../shared/sessionEvents.js'
import { getConfig } from '../config.js'
import { vehicles } from '../../src/data/hyundaiData.js'

const config = getConfig()

// ─── Rule-based extraction ────────────────────────────────────────────────────

/**
 * Extracts a structured summary from a session event log using purely
 * deterministic rules — no LLM involved.
 */
export const extractSessionSummary = (events: SessionEvent[]): SessionSummaryExtract => {
  const vehicleViewCounts: Record<string, number> = {}
  const comparedIds = new Set<string>()
  const filtersApplied = new Set<string>()
  let buildAndPriceStarted = false
  let lastActivityTs = 0

  for (const event of events) {
    if (event.ts > lastActivityTs) lastActivityTs = event.ts

    if (event.type !== 'ui_action') continue

    switch (event.action) {
      case 'view_vehicle':
        vehicleViewCounts[event.target] = (vehicleViewCounts[event.target] ?? 0) + 1
        break
      case 'add_to_compare':
        comparedIds.add(event.target)
        break
      case 'remove_from_compare':
        comparedIds.delete(event.target)
        break
      case 'filter_applied':
        if (event.target) filtersApplied.add(event.target)
        break
      case 'build_and_price_started':
        buildAndPriceStarted = true
        break
    }
  }

  // Sort vehicle IDs by view count descending, then by recency (last occurrence)
  const vehicleIds = Object.entries(vehicleViewCounts)
    .sort(([, countA], [, countB]) => countB - countA)
    .map(([id]) => id)

  return {
    vehicleIds,
    comparedVehicleIds: [...comparedIds],
    filtersApplied: [...filtersApplied],
    buildAndPriceStarted,
    lastActivityTs,
  }
}

// ─── Rule-based fallback sentence ────────────────────────────────────────────

const getVehicleDisplayName = (vehicleId: string): string => {
  const vehicle = vehicles.find((v) => v.id === vehicleId)
  return vehicle ? vehicle.model : vehicleId
}

export const buildRuleBasedSummarySentence = (extract: SessionSummaryExtract): string => {
  const parts: string[] = []

  if (extract.filtersApplied.length > 0) {
    const categories = extract.filtersApplied.join(' and ')
    parts.push(`You were browsing Hyundai ${categories}`)
  }

  if (extract.vehicleIds.length > 0) {
    const names = extract.vehicleIds
      .slice(0, 2)
      .map((id) => getVehicleDisplayName(id))
      .join(' and ')
    const verb = extract.filtersApplied.length > 0 ? ', especially the' : 'You seemed interested in the'
    parts.push(`${verb} ${names}`)
  }

  if (extract.comparedVehicleIds.length >= 2) {
    const compared = extract.comparedVehicleIds
      .slice(0, 2)
      .map((id) => getVehicleDisplayName(id))
      .join(' and ')
    parts.push(`and compared the ${compared}`)
  }

  if (extract.buildAndPriceStarted) {
    parts.push('and started a Build & Price')
  }

  if (parts.length === 0) {
    return "You were exploring Hyundai's lineup."
  }

  return parts.join(', ') + '.'
}

// ─── LLM phrase call ──────────────────────────────────────────────────────────

/**
 * Calls the OpenAI chat API to turn a structured extract into one friendly
 * sentence. Falls back to the rule-based sentence if the API key is missing
 * or the request fails.
 */
export const phraseSessionSummary = async (extract: SessionSummaryExtract): Promise<string> => {
  const fallback = buildRuleBasedSummarySentence(extract)

  if (!config.openAiApiKey) {
    return fallback
  }

  const vehicleNames = extract.vehicleIds.slice(0, 3).map(getVehicleDisplayName)
  const comparedNames = extract.comparedVehicleIds.slice(0, 2).map(getVehicleDisplayName)

  const structuredInput = JSON.stringify({
    filters_applied: extract.filtersApplied,
    vehicles_viewed: vehicleNames,
    vehicles_compared: comparedNames,
    build_and_price_started: extract.buildAndPriceStarted,
  })

  const systemPrompt = [
    'You are a friendly Hyundai assistant.',
    'Given a JSON object summarising a guest browsing session, produce exactly ONE sentence in second-person',
    'that describes what the user seemed interested in, e.g.',
    '"You seemed interested in SUVs, especially the TUCSON Hybrid."',
    'Rules: one sentence, no extra commentary, no apologies, no markdown, end with a period.',
  ].join(' ')

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openAiApiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0,
        max_tokens: 80,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: structuredInput },
        ],
      }),
    })

    if (!response.ok) return fallback

    const json = await response.json() as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const text = json.choices?.[0]?.message?.content?.trim()
    return text ?? fallback
  } catch {
    return fallback
  }
}

// ─── Combined entry point ─────────────────────────────────────────────────────

export const summarizeSessionEvents = async (
  events: SessionEvent[],
): Promise<{ extract: SessionSummaryExtract; summary: string; withinTtl: boolean }> => {
  const extract = extractSessionSummary(events)
  const withinTtl = extract.lastActivityTs > 0 && isWithinSessionTtl(extract.lastActivityTs)
  const summary = await phraseSessionSummary(extract)
  return { extract, summary, withinTtl }
}
