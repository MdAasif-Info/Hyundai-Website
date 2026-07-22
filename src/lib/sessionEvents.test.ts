import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearSuppressBootstrapHistory,
  clearPendingSessionResume,
  clearGuestSessionEvents,
  logSessionEvent,
  makeAddToCompareEvent,
  makeBuildAndPriceStartedEvent,
  makeChatEvent,
  makeFilterAppliedEvent,
  makeRemoveFromCompareEvent,
  makeViewVehicleEvent,
  persistPendingSessionResume,
  persistSuppressBootstrapHistory,
  persistGuestResumeSnapshot,
  readGuestResumeSnapshot,
  readLastActivityTs,
  readPendingSessionResume,
  readSuppressBootstrapHistory,
  readSessionEventLog,
  readSessionEvents,
} from './sessionEvents'
import { isWithinSessionTtl, SESSION_TTL_MS } from '../../shared/sessionEvents'

// ─── localStorage mock ────────────────────────────────────────────────────────

const store: Record<string, string> = {}
const localStorageMock = {
  getItem: (key: string) => store[key] ?? null,
  setItem: (key: string, value: string) => { store[key] = value },
  removeItem: (key: string) => { delete store[key] },
  clear: () => { for (const k of Object.keys(store)) delete store[k] },
}

Object.defineProperty(globalThis, 'localStorage', { value: localStorageMock, writable: true })

afterEach(() => {
  localStorageMock.clear()
})

// ─── TTL boundary ─────────────────────────────────────────────────────────────

describe('isWithinSessionTtl', () => {
  it('returns true when activity was just under 48 hours ago', () => {
    const now = Date.now()
    const justUnder = now - SESSION_TTL_MS + 1000 // 1 s inside window
    expect(isWithinSessionTtl(justUnder, now)).toBe(true)
  })

  it('returns false when activity was just over 48 hours ago', () => {
    const now = Date.now()
    const justOver = now - SESSION_TTL_MS - 1000 // 1 s outside window
    expect(isWithinSessionTtl(justOver, now)).toBe(false)
  })

  it('returns true for activity exactly at the TTL boundary', () => {
    const now = Date.now()
    expect(isWithinSessionTtl(now - SESSION_TTL_MS, now)).toBe(true)
  })

  it('returns true for very recent activity (1 minute ago)', () => {
    const now = Date.now()
    expect(isWithinSessionTtl(now - 60_000, now)).toBe(true)
  })
})

// ─── logSessionEvent / readSessionEvents ──────────────────────────────────────

describe('logSessionEvent', () => {
  it('persists a chat event and reads it back', () => {
    const event = makeChatEvent('user', 'Show me SUVs')
    logSessionEvent(event)
    const events = readSessionEvents()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'chat', role: 'user', text: 'Show me SUVs' })
  })

  it('accumulates multiple events in order', () => {
    logSessionEvent(makeViewVehicleEvent('tucson-2026'))
    logSessionEvent(makeAddToCompareEvent('tucson-2026'))
    logSessionEvent(makeFilterAppliedEvent('SUVs'))
    const events = readSessionEvents()
    expect(events).toHaveLength(3)
    expect(events[0]).toMatchObject({ action: 'view_vehicle', target: 'tucson-2026' })
    expect(events[1]).toMatchObject({ action: 'add_to_compare', target: 'tucson-2026' })
    expect(events[2]).toMatchObject({ action: 'filter_applied', target: 'SUVs' })
  })

  it('updates lastActivityTs on each write', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    logSessionEvent(makeViewVehicleEvent('kona-2026'))

    vi.setSystemTime(new Date('2026-01-01T01:00:00Z'))
    logSessionEvent(makeFilterAppliedEvent('Sedans'))

    const log = readSessionEventLog()
    expect(log?.lastActivityTs).toBe(new Date('2026-01-01T01:00:00Z').getTime())
    vi.useRealTimers()
  })

  it('silently handles localStorage being unavailable', () => {
    const original = globalThis.localStorage.setItem
    globalThis.localStorage.setItem = () => { throw new Error('quota exceeded') }
    expect(() => logSessionEvent(makeViewVehicleEvent('venue-2026'))).not.toThrow()
    globalThis.localStorage.setItem = original
  })

  it('trims to 500 events to cap storage', () => {
    for (let i = 0; i < 510; i++) {
      logSessionEvent(makeViewVehicleEvent(`vehicle-${i}`))
    }
    const events = readSessionEvents()
    expect(events.length).toBeLessThanOrEqual(500)
  })
})

// ─── clearGuestSessionEvents ──────────────────────────────────────────────────

describe('clearGuestSessionEvents', () => {
  it('removes the stored key', () => {
    logSessionEvent(makeViewVehicleEvent('tucson-2026'))
    persistGuestResumeSnapshot(
      {
        current_page: '/us/en/suvs',
        current_component: 'VehicleGrid',
        active_filters: { body_style: 'SUVs' },
        selected_vehicle: null,
        visible_components: ['VehicleGrid'],
        scroll_position: 0,
        comparison_vehicle_ids: [],
        highlighted_vehicle_id: null,
        open_modal: null,
      },
      [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
    )
    expect(readSessionEvents()).toHaveLength(1)
    clearGuestSessionEvents()
    expect(readSessionEvents()).toHaveLength(0)
    expect(readLastActivityTs()).toBeNull()
    expect(readGuestResumeSnapshot()).toBeNull()
  })

  it('is a no-op when nothing is stored', () => {
    expect(() => clearGuestSessionEvents()).not.toThrow()
  })
})

// ─── helper event factory shapes ─────────────────────────────────────────────

describe('event factories', () => {
  it('makeViewVehicleEvent sets correct action + target', () => {
    const e = makeViewVehicleEvent('ioniq-5-2026')
    expect(e.type).toBe('ui_action')
    if (e.type === 'ui_action') {
      expect(e.action).toBe('view_vehicle')
      expect(e.target).toBe('ioniq-5-2026')
    }
  })

  it('makeAddToCompareEvent and makeRemoveFromCompareEvent', () => {
    const add = makeAddToCompareEvent('santa-fe-2026')
    const remove = makeRemoveFromCompareEvent('santa-fe-2026')
    expect(add.type === 'ui_action' && add.action).toBe('add_to_compare')
    expect(remove.type === 'ui_action' && remove.action).toBe('remove_from_compare')
  })

  it('makeBuildAndPriceStartedEvent has empty target', () => {
    expect(makeBuildAndPriceStartedEvent()).toMatchObject({
      type: 'ui_action',
      action: 'build_and_price_started',
      target: '',
    })
  })

  it('persists and reads a guest resume snapshot', () => {
    persistGuestResumeSnapshot(
      {
        current_page: '/us/en/suvs',
        current_component: 'VehicleGrid',
        active_filters: { body_style: 'SUVs' },
        selected_vehicle: null,
        visible_components: ['VehicleGrid'],
        scroll_position: 0,
        comparison_vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
        highlighted_vehicle_id: 'tucson-2026',
        open_modal: 'comparison',
      },
      [{ type: 'compare_vehicles', vehicle_ids: ['tucson-2026', 'santa-fe-2026'] }],
    )

    expect(readGuestResumeSnapshot()).toEqual({
      uiState: {
        current_page: '/us/en/suvs',
        current_component: 'VehicleGrid',
        active_filters: { body_style: 'SUVs' },
        selected_vehicle: null,
        visible_components: ['VehicleGrid'],
        scroll_position: 0,
        comparison_vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
        highlighted_vehicle_id: 'tucson-2026',
        open_modal: 'comparison',
      },
      lastActions: [{ type: 'compare_vehicles', vehicle_ids: ['tucson-2026', 'santa-fe-2026'] }],
    })
  })

  it('persists and clears a pending session resume', () => {
    persistPendingSessionResume({
      summary: 'Resume summary',
      extract: {
        vehicleIds: ['tucson-2026'],
        comparedVehicleIds: ['tucson-2026', 'santa-fe-2026'],
        filtersApplied: ['SUVs'],
        buildAndPriceStarted: false,
        lastActivityTs: Date.now(),
      },
      lastUiState: {
        current_page: '/us/en/suvs',
        current_component: 'ComparisonComponent',
        active_filters: { body_style: 'SUVs' },
        selected_vehicle: null,
        visible_components: ['VehicleGrid', 'ComparisonComponent'],
        scroll_position: 0,
        comparison_vehicle_ids: ['tucson-2026', 'santa-fe-2026'],
        highlighted_vehicle_id: null,
        open_modal: 'comparison',
      },
      lastActions: [{ type: 'compare_vehicles', vehicle_ids: ['tucson-2026', 'santa-fe-2026'] }],
      withinTtl: true,
    })

    expect(readPendingSessionResume()?.summary).toBe('Resume summary')

    clearPendingSessionResume()
    expect(readPendingSessionResume()).toBeNull()
  })

  it('persists and clears the bootstrap history suppression flag', () => {
    expect(readSuppressBootstrapHistory()).toBe(false)

    persistSuppressBootstrapHistory()
    expect(readSuppressBootstrapHistory()).toBe(true)

    clearSuppressBootstrapHistory()
    expect(readSuppressBootstrapHistory()).toBe(false)
  })
})
