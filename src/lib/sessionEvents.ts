import type { UIAction, UIState } from '../../shared/agent.js'
import type { SessionEvent, SessionEventLog, SessionResumeData } from '../../shared/sessionEvents.js'

export const SESSION_EVENTS_KEY = 'hyundai_session_events'
export const SESSION_RESUME_SNAPSHOT_KEY = 'hyundai_session_resume_snapshot'
export const PENDING_SESSION_RESUME_KEY = 'hyundai_pending_session_resume'
export const SUPPRESS_BOOTSTRAP_HISTORY_KEY = 'hyundai_suppress_bootstrap_history'

export type SessionResumeSnapshot = {
  uiState: UIState | null
  lastActions: UIAction[]
}

// ─── Read ─────────────────────────────────────────────────────────────────────

export const readSessionEventLog = (): SessionEventLog | null => {
  try {
    const raw = localStorage.getItem(SESSION_EVENTS_KEY)
    if (!raw) return null
    return JSON.parse(raw) as SessionEventLog
  } catch {
    return null
  }
}

export const readSessionEvents = (): SessionEvent[] => readSessionEventLog()?.events ?? []

export const readLastActivityTs = (): number | null => readSessionEventLog()?.lastActivityTs ?? null

export const readGuestResumeSnapshot = (): SessionResumeSnapshot | null => {
  try {
    const raw = localStorage.getItem(SESSION_RESUME_SNAPSHOT_KEY)
    if (!raw) return null
    return JSON.parse(raw) as SessionResumeSnapshot
  } catch {
    return null
  }
}

export const readPendingSessionResume = (): SessionResumeData | null => {
  try {
    const raw = localStorage.getItem(PENDING_SESSION_RESUME_KEY)
    if (!raw) return null
    return JSON.parse(raw) as SessionResumeData
  } catch {
    return null
  }
}

export const readSuppressBootstrapHistory = (): boolean => {
  try {
    return localStorage.getItem(SUPPRESS_BOOTSTRAP_HISTORY_KEY) === 'true'
  } catch {
    return false
  }
}

// ─── Write ────────────────────────────────────────────────────────────────────

export const logSessionEvent = (event: SessionEvent): void => {
  try {
    const log = readSessionEventLog()
    const events = log?.events ?? []
    // Cap at 500 events so localStorage doesn't grow unboundedly
    const trimmed = events.length >= 500 ? events.slice(-499) : events
    const next: SessionEventLog = {
      events: [...trimmed, event],
      lastActivityTs: event.ts,
    }
    localStorage.setItem(SESSION_EVENTS_KEY, JSON.stringify(next))
  } catch {
    // localStorage may be unavailable (private mode, quota exceeded) — silently ignore
  }
}

export const persistGuestResumeSnapshot = (uiState: UIState, lastActions: UIAction[]): void => {
  try {
    localStorage.setItem(
      SESSION_RESUME_SNAPSHOT_KEY,
      JSON.stringify({ uiState, lastActions } satisfies SessionResumeSnapshot),
    )
  } catch {
    // ignore
  }
}

export const persistPendingSessionResume = (resumeData: SessionResumeData): void => {
  try {
    localStorage.setItem(PENDING_SESSION_RESUME_KEY, JSON.stringify(resumeData))
  } catch {
    // ignore
  }
}

export const persistSuppressBootstrapHistory = (): void => {
  try {
    localStorage.setItem(SUPPRESS_BOOTSTRAP_HISTORY_KEY, 'true')
  } catch {
    // ignore
  }
}

export const clearPendingSessionResume = (): void => {
  try {
    localStorage.removeItem(PENDING_SESSION_RESUME_KEY)
  } catch {
    // ignore
  }
}

export const clearSuppressBootstrapHistory = (): void => {
  try {
    localStorage.removeItem(SUPPRESS_BOOTSTRAP_HISTORY_KEY)
  } catch {
    // ignore
  }
}

// ─── Clear ────────────────────────────────────────────────────────────────────

/** Call after guest events have been merged into the authenticated user's profile */
export const clearGuestSessionEvents = (): void => {
  try {
    localStorage.removeItem(SESSION_EVENTS_KEY)
    localStorage.removeItem(SESSION_RESUME_SNAPSHOT_KEY)
  } catch {
    // ignore
  }
}

// ─── Helpers for event creation ───────────────────────────────────────────────

export const makeViewVehicleEvent = (vehicleId: string): SessionEvent => ({
  type: 'ui_action',
  action: 'view_vehicle',
  target: vehicleId,
  ts: Date.now(),
})

export const makeAddToCompareEvent = (vehicleId: string): SessionEvent => ({
  type: 'ui_action',
  action: 'add_to_compare',
  target: vehicleId,
  ts: Date.now(),
})

export const makeRemoveFromCompareEvent = (vehicleId: string): SessionEvent => ({
  type: 'ui_action',
  action: 'remove_from_compare',
  target: vehicleId,
  ts: Date.now(),
})

export const makeFilterAppliedEvent = (filter: string): SessionEvent => ({
  type: 'ui_action',
  action: 'filter_applied',
  target: filter,
  ts: Date.now(),
})

export const makeBuildAndPriceStartedEvent = (): SessionEvent => ({
  type: 'ui_action',
  action: 'build_and_price_started',
  target: '',
  ts: Date.now(),
})

export const makeChatEvent = (
  role: 'user' | 'assistant',
  text: string,
): SessionEvent => ({
  type: 'chat',
  role,
  text,
  ts: Date.now(),
})

// ─── TTL re-export for convenience ────────────────────────────────────────────

export { isWithinSessionTtl } from '../../shared/sessionEvents.js'
