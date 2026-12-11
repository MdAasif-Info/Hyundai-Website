import type { ToolName, UIState } from '../../shared/agent.js'

const retrievalTools = ['searchVehicles', 'searchKnowledge', 'searchOffers'] as const satisfies ToolName[]

export const componentCapabilityRegistry: Record<string, ToolName[]> = {
  HeroNav: ['navigate'],
  VehicleGrid: ['update_vehicle_filters', 'sort_vehicles', 'highlight_vehicle', 'search_vehicle'],
  FilterBar: ['update_vehicle_filters', 'clear_filters', 'sort_vehicles'],
  ComparisonComponent: ['compare_vehicles'],
  ModalHost: ['open_modal', 'compare_vehicles'],
  ChatPanel: [],
}

export const getAvailableTools = (uiState: UIState) => {
  const visibleTools = new Set<ToolName>(retrievalTools)

  for (const component of uiState.visible_components) {
    const capabilities = componentCapabilityRegistry[component] ?? []
    for (const capability of capabilities) {
      visibleTools.add(capability)
    }
  }

  return [...visibleTools]
}

export const getCurrentComponentActions = (uiState: UIState) => componentCapabilityRegistry[uiState.current_component] ?? []

export const getVisibleComponentCapabilities = (uiState: UIState) =>
  uiState.visible_components.map((component) => ({
    component,
    supported_actions: componentCapabilityRegistry[component] ?? [],
  }))
