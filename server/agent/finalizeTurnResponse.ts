import type { AgentTurnResponse, UIAction, UIState } from '../../shared/agent.js'
import { findVehicleMatchesInPrompt } from './catalog.js'
import { validateUiAction } from './validation.js'

const sameVehicleSet = (left: string[], right: string[]) => {
  if (left.length !== right.length) {
    return false
  }

  const leftSet = new Set(left)
  return right.every((id) => leftSet.has(id))
}

const uiActionAlreadyTargetsVehicleSet = (uiState: UIState, uiAction: UIAction | null, vehicleIds: string[]) => {
  if (!uiAction) {
    return false
  }

  if (uiAction.type === 'compare_vehicles') {
    return sameVehicleSet(uiAction.vehicle_ids, vehicleIds)
  }

  if (uiAction.type === 'update_vehicle_filters' && uiAction.filters.ids) {
    return sameVehicleSet(uiAction.filters.ids, vehicleIds)
  }

  if (
    uiAction.type === 'update_vehicle_filters' &&
    !uiAction.filters.ids &&
    vehicleIds.length === 1 &&
    uiAction.highlight_vehicle_id === vehicleIds[0]
  ) {
    return true
  }

  if (uiAction.type === 'navigate' && vehicleIds.length === 1) {
    return uiAction.url === `/vehicles/${vehicleIds[0]}`
  }

  if (uiAction.type === 'sort_vehicles' && uiState.active_filters.ids) {
    return sameVehicleSet(uiState.active_filters.ids, vehicleIds)
  }

  return false
}

const buildVehicleSetUiAction = (uiAction: UIAction | null, vehicleIds: string[]): UIAction => ({
  type: 'update_vehicle_filters',
  filters: { ids: vehicleIds },
  ...(uiAction?.type === 'highlight_vehicle' && vehicleIds.includes(uiAction.id)
    ? { highlight_vehicle_id: uiAction.id }
    : uiAction?.type === 'update_vehicle_filters' &&
        typeof uiAction.highlight_vehicle_id === 'string' &&
        vehicleIds.includes(uiAction.highlight_vehicle_id)
      ? { highlight_vehicle_id: uiAction.highlight_vehicle_id }
      : {}),
})

export const finalizeAgentTurnResponse = (uiState: UIState, response: AgentTurnResponse): AgentTurnResponse => {
  const vehicleIds = response.intent.vehicle_ids ?? findVehicleMatchesInPrompt(response.response).map((vehicle) => vehicle.id)
  if (vehicleIds.length === 0) {
    return response
  }

  const nextResponse =
    response.intent.vehicle_ids && response.intent.vehicle_ids.length > 0
      ? response
      : {
          ...response,
          intent: {
            ...response.intent,
            vehicle_ids: vehicleIds,
          },
        }

  if (uiActionAlreadyTargetsVehicleSet(uiState, nextResponse.ui_action, vehicleIds)) {
    return nextResponse
  }

  const reconciledAction = buildVehicleSetUiAction(nextResponse.ui_action, vehicleIds)
  const validation = validateUiAction(reconciledAction, uiState)
  if (validation.status !== 'passed') {
    return nextResponse
  }

  return {
    ...nextResponse,
    ui_action: reconciledAction,
    validation,
  }
}