import type { Vehicle } from '../data/hyundaiData'
import { SMALL_TALK_INTENT, UNANSWERABLE_INTENT, type AgentIntent, type UIAction } from '../../shared/agent'

export const getVehicleCollectionLabel = (vehicle: Vehicle, preferredCollection: string | undefined) => {
  const collections = vehicle.collections ?? [vehicle.category]

  if (preferredCollection && collections.includes(preferredCollection as (typeof collections)[number])) {
    return preferredCollection
  }

  return vehicle.category
}

export const formatVehicleSuggestionReply = (
  intro: string,
  heading: string,
  hits: Vehicle[],
  preferredCollection: string | undefined,
) => {
  if (hits.length === 0) {
    return intro
  }

  const lead = hits[0]
  const list = hits
    .slice(0, 4)
    .map(
      (vehicle) =>
        `- ${vehicle.model} · $${vehicle.msrp.toLocaleString()} · ${getVehicleCollectionLabel(vehicle, preferredCollection)}`,
    )
    .join('\n')

  return [
    intro,
    '',
    'As you see on the left side:',
    heading,
    '',
    `Top match: ${lead.year} ${lead.model} starting at $${lead.msrp.toLocaleString()}. ${lead.blurb}`,
    list,
  ].join('\n')
}

const isVehicleDetailNavigation = (uiAction: UIAction | null) =>
  uiAction?.type === 'navigate' && uiAction.url.startsWith('/vehicles/')

const hasResolvedVehicleSet = (intent: AgentIntent) =>
  Array.isArray(intent.vehicle_ids) && intent.vehicle_ids.length > 0

export const buildAssistantReplyContent = ({
  responseText,
  intent,
  uiAction,
  suggestionVehicles,
  preferredCollection,
}: {
  responseText: string
  intent: AgentIntent
  uiAction: UIAction | null
  suggestionVehicles: Vehicle[]
  preferredCollection: string | undefined
}) => {
  if (isVehicleDetailNavigation(uiAction)) {
    return responseText
  }

  if (hasResolvedVehicleSet(intent)) {
    return responseText
  }

  // Greetings, thanks and questions we can't answer are shown as-is, without a "Suggested vehicles" list.
  if (intent.type === SMALL_TALK_INTENT || intent.type === UNANSWERABLE_INTENT) {
    return responseText
  }

  return formatVehicleSuggestionReply(responseText, 'Suggested vehicles', suggestionVehicles, preferredCollection)
}