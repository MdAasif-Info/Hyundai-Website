export type FilterState = {
  body_style?: string
  fuel?: 'Gas' | 'Hybrid' | 'Electric'
  price_max?: number
  ids?: string[]
}

export type UIState = {
  current_page: string
  current_component: string
  active_filters: FilterState
  selected_vehicle: string | null
  visible_components: string[]
  scroll_position: number
  sort_option?: string
  comparison_vehicle_ids: string[]
  highlighted_vehicle_id: string | null
  open_modal: string | null
}

export type NavigateAction = {
  type: 'navigate'
  url: string
}

export type UpdateVehicleFiltersAction = {
  type: 'update_vehicle_filters'
  filters: FilterState
  highlight_vehicle_id?: string
}

export type CompareVehiclesAction = {
  type: 'compare_vehicles'
  vehicle_ids: string[]
}

export type OpenModalAction = {
  type: 'open_modal'
  name: string
}

export type ScrollToComponentAction = {
  type: 'scroll_to_component'
  id: string
}

export type HighlightVehicleAction = {
  type: 'highlight_vehicle'
  id: string
}

export type SearchVehicleAction = {
  type: 'search_vehicle'
  query: string
}

export type ClearFiltersAction = {
  type: 'clear_filters'
}

export type SortVehiclesAction = {
  type: 'sort_vehicles'
  option: string
}

export type UIAction =
  | NavigateAction
  | UpdateVehicleFiltersAction
  | CompareVehiclesAction
  | OpenModalAction
  | ScrollToComponentAction
  | HighlightVehicleAction
  | SearchVehicleAction
  | ClearFiltersAction
  | SortVehiclesAction

export type AgentMessage = {
  role: 'user' | 'assistant'
  content: string
  usage?: AgentUsage | null
}

export type AgentIntent = {
  type: string
  filters?: FilterState
  vehicle_ids?: string[]
  query?: string
  route?: string
}

export type AgentValidation = {
  status: 'passed' | 'retried' | 'failed'
  retries: number
  errors: string[]
}

export type ToolMemory = {
  tool: string
  resultIds: string[]
}

export type AgentUsage = {
  planner: 'heuristic' | 'openai' | string
  input_tokens: number | null
  output_tokens: number | null
  estimated_cost_usd: number | null
}

export type AgentTurnInputSource =
  | {
      type: 'free_text'
    }
  | {
      type: 'category_button'
      category: string
    }

export type AgentTurnRequest = {
  prompt: string
  ui_state: UIState
  history: AgentMessage[]
  last_actions: UIAction[]
  input_source?: AgentTurnInputSource
}

export type AgentTurnResponse = {
  ok: boolean
  intent: AgentIntent
  ui_action: UIAction | null
  response: string
  suggestions: string[]
  usage: AgentUsage | null
  tools_called: string[]
  retrieval: {
    sql_vehicle_ids: string[]
    semantic_vehicle_ids: string[]
  }
  validation: AgentValidation
}

export const ALL_TOOL_NAMES = [
  'navigate',
  'update_vehicle_filters',
  'compare_vehicles',
  'open_modal',
  'scroll_to_component',
  'highlight_vehicle',
  'search_vehicle',
  'clear_filters',
  'sort_vehicles',
  'searchVehicles',
  'searchKnowledge',
] as const

export type ToolName = (typeof ALL_TOOL_NAMES)[number]
