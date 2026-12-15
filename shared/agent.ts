import type { VehicleSpecKey } from './vehicleSpecs'
import type { GuideTurn } from './guide.js'

export type FilterState = {
  body_style?: string
  fuel?: 'Gas' | 'Hybrid' | 'Electric'
  price_max?: number
  ids?: string[]
  feature_query?: string
  /** Minimum seating capacity, e.g. 7 for "7 seater" / "three rows". */
  seats_min?: number
  /** Maximum seating capacity, e.g. 5 for "only 5 seats" / "up to 5 seats". */
  seats_max?: number
  /** Required drivetrain availability, e.g. AWD. */
  drivetrain?: Drivetrain
}

export type Drivetrain = 'AWD' | 'FWD' | 'RWD'

/** Shared by the server filters and the browser grid so both always agree. */
export const vehicleHasDrivetrain = (available: string | undefined, wanted: Drivetrain) => {
  if (!available) return false
  if (wanted === 'AWD') return /\b(awd|htrac|all[- ]wheel)\b/i.test(available)
  if (wanted === 'FWD') return /\b(fwd|front[- ]wheel)\b/i.test(available)
  return /\b(rwd|rear[- ]wheel)\b/i.test(available)
}

export const vehicleHasSeats = (seating: number | undefined, seatsMin?: number, seatsMax?: number) => {
  // Concepts and upcoming models have no seat count, so they never match a seat filter.
  if (seating === undefined) return false
  return (seatsMin === undefined || seating >= seatsMin) && (seatsMax === undefined || seating <= seatsMax)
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
  /** Set on user messages that were spoken rather than typed (client-side only). */
  inputMode?: 'voice'
  /** Client-side id used to track which reply is being read aloud. */
  id?: string
}

export type AgentIntent = {
  type: string
  filters?: FilterState
  vehicle_ids?: string[]
  query?: string
  route?: string
}

/** Intent of a conversational reply ("hi", "thanks") that involves no vehicles. */
export const SMALL_TALK_INTENT = 'small_talk'

/** Intent of a question the assistant can't map to Hyundai content or a site action. */
export const UNANSWERABLE_INTENT = 'unanswerable'
export const UNANSWERABLE_RESPONSE = "I don't know how to answer that. Can you try asking it in a different way?"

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
      /** A transcribed voice message; planned exactly like typed text. */
      type: 'voice'
    }
  | {
      type: 'category_button'
      category: string
    }

export type ConversationIdentity =
  | {
      type: 'guest'
      guest_session_id: string
    }
  | {
      type: 'user'
      user_id: string
    }

export type ConversationStateSnapshot = {
  conversation_id: string
  messages: AgentMessage[]
  ui_state: UIState
  last_actions: UIAction[]
  resume_greeting: string | null
}

export type AuthenticatedUser = {
  id: string
  name: string | null
  email: string
}

export type AuthStatus =
  | {
      kind: 'guest'
      guest_session_id: string
    }
  | {
      kind: 'authenticated'
      user: AuthenticatedUser
    }

export type SessionBootstrapResponse = {
  ok: boolean
  auth: AuthStatus
  conversation: ConversationStateSnapshot
}

export type SyncStateRequest = {
  conversation_id?: string
  ui_action?: UIAction | null
  ui_state: UIState
  last_actions: UIAction[]
}

export type SyncStateResponse = {
  ok: boolean
  conversation_id: string
}

export type AuthSuccessResponse = {
  ok: boolean
  accessToken: string
}

export type RefreshAccessTokenResponse = {
  ok: boolean
  accessToken: string
}

export type AuthCredentials = {
  email: string
  password: string
}

export type AgentTurnRequest = {
  prompt: string
  conversation_id?: string
  ui_state?: UIState
  history?: AgentMessage[]
  last_actions?: UIAction[]
  input_source?: AgentTurnInputSource
  session_summary?: string
}

export type AgentTurnResponse = {
  ok: boolean
  conversation_id: string
  intent: AgentIntent
  ui_action: UIAction | null
  response: string
  highlighted_specs?: VehicleSpecKey[]
  suggestions: string[]
  usage: AgentUsage | null
  tools_called: string[]
  retrieval: {
    sql_vehicle_ids: string[]
    semantic_vehicle_ids: string[]
  }
  validation: AgentValidation
  /** Present when the turn is part of a guided "quick questions" search. */
  guide?: GuideTurn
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
  'searchOffers',
] as const

export type ToolName = (typeof ALL_TOOL_NAMES)[number]
