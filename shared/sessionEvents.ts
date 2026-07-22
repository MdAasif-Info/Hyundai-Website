import type { UIAction, UIState } from './agent.js'

// ─── Event types ──────────────────────────────────────────────────────────────

export type SessionChatEvent = {
  type: 'chat'
  role: 'user' | 'assistant'
  text: string
  ts: number
}

export type SessionUiActionEvent = {
  type: 'ui_action'
  action: string
  target: string
  meta?: Record<string, unknown>
  ts: number
}

export type SessionEvent = SessionChatEvent | SessionUiActionEvent

// ─── Envelope persisted to localStorage / DB ─────────────────────────────────

export type SessionEventLog = {
  events: SessionEvent[]
  lastActivityTs: number
}

// ─── Rule-based extraction (no LLM) ──────────────────────────────────────────

export type SessionSummaryExtract = {
  /** Vehicle IDs the user viewed or highlighted, most-recent last */
  vehicleIds: string[]
  /** Vehicle IDs explicitly added to the compare tray */
  comparedVehicleIds: string[]
  /** Body style / category filters the user applied, e.g. ['SUVs', 'Hybrid and EV'] */
  filtersApplied: string[]
  /** True when a build_and_price_started event is present */
  buildAndPriceStarted: boolean
  /** ts of the most recent event */
  lastActivityTs: number
}

// ─── Resume data returned by the server after merge ──────────────────────────

export type SessionResumeData = {
  /** One-sentence LLM-generated summary (or rule-based fallback) */
  summary: string
  /** Structured extract used to restore UI state */
  extract: SessionSummaryExtract
  /** Last persisted UI state from the guest conversation */
  lastUiState: UIState | null
  /** Last persisted UI actions from the guest conversation */
  lastActions: UIAction[]
  /** False when lastActivityTs is > 48 h ago — suppress the resume card */
  withinTtl: boolean
}

export const SESSION_TTL_MS = 48 * 60 * 60 * 1000 // 2 days

export const isWithinSessionTtl = (lastActivityTs: number, now = Date.now()): boolean =>
  now - lastActivityTs <= SESSION_TTL_MS
