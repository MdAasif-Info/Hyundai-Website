import type { Vehicle } from '../data/hyundaiData'
import type { AgentIntent, UIAction } from '../../shared/agent'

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

const isVehicleRecommendationIntent = (intent: AgentIntent) =>
  intent.type === 'recommend_vehicle' || intent.type === 'filter_and_recommend'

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

  if (isVehicleRecommendationIntent(intent) && intent.vehicle_ids && intent.vehicle_ids.length > 0) {
    return responseText
  }

  return formatVehicleSuggestionReply(responseText, 'Suggested vehicles', suggestionVehicles, preferredCollection)
}