// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const buildGuestBootstrapResponse = () => ({
  ok: true,
  auth: {
    kind: 'guest' as const,
    guest_session_id: 'guest-1',
  },
  conversation: {
    conversation_id: 'conversation-guest',
    messages: [],
    ui_state: {
      current_page: '/us/en',
      current_component: 'VehicleGrid',
      active_filters: {},
      selected_vehicle: null,
      visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
      scroll_position: 0,
      sort_option: 'featured',
      comparison_vehicle_ids: [],
      highlighted_vehicle_id: null,
      open_modal: null,
    },
    last_actions: [],
    resume_greeting: null,
  },
})

const buildAuthenticatedBootstrapResponse = () => ({
  ok: true,
  auth: {
    kind: 'authenticated' as const,
    user: {
      id: 'user-1',
      email: 'owner@example.com',
    },
  },
  conversation: {
    conversation_id: 'conversation-user',
    messages: [
      { role: 'user' as const, content: 'performance vehicles' },
      { role: 'assistant' as const, content: 'Showing Hyundai performance vehicles.' },
    ],
    ui_state: {
      current_page: '/us/en/performance',
      current_component: 'ComparisonComponent',
      active_filters: { body_style: 'Performance' },
      selected_vehicle: null,
      visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel', 'ComparisonComponent'],
      scroll_position: 0,
      sort_option: 'featured',
      comparison_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
      highlighted_vehicle_id: 'elantra-n-2026',
      open_modal: 'comparison',
    },
    last_actions: [
      { type: 'update_vehicle_filters' as const, filters: { body_style: 'Performance' } },
      { type: 'compare_vehicles' as const, vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'] },
    ],
    resume_greeting: 'Looks like you were comparing the IONIQ 5 N and ELANTRA N - want to keep going with that?',
  },
})

const buildMergeGuestResponse = () => ({
  ok: true,
  resume: {
    summary: 'You seemed interested in performance features in vehicles.',
    extract: {
      vehicleIds: ['ioniq-5-n-2025', 'elantra-n-2026'],
      comparedVehicleIds: ['ioniq-5-n-2025', 'elantra-n-2026'],
      filtersApplied: ['Performance'],
      buildAndPriceStarted: false,
      lastActivityTs: Date.now(),
    },
    lastUiState: {
      current_page: '/us/en/performance',
      current_component: 'VehicleGrid',
      active_filters: { body_style: 'Performance' },
      selected_vehicle: null,
      visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
      scroll_position: 0,
      sort_option: 'featured',
      comparison_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
      highlighted_vehicle_id: 'elantra-n-2026',
      open_modal: 'comparison',
    },
    lastActions: [
      { type: 'update_vehicle_filters' as const, filters: { body_style: 'Performance' } },
      { type: 'compare_vehicles' as const, vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'] },
    ],
    withinTtl: true,
  },
})

const mockJsonResponse = ({
  ok,
  status = ok ? 200 : 500,
  body,
}: {
  ok: boolean
  status?: number
  body: unknown
}) => ({
  ok,
  status,
  json: async () => body,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  clone: () => ({
    json: async () => body,
  }),
})

class IntersectionObserverMock {
  observe() {
    return undefined
  }

  disconnect() {
    return undefined
  }

  unobserve() {
    return undefined
  }
}

const readAuthorizationHeader = (init: RequestInit | undefined) => {
  if (!init?.headers) {
    return null
  }

  if (init.headers instanceof Headers) {
    return init.headers.get('Authorization')
  }

  if (Array.isArray(init.headers)) {
    const entry = init.headers.find(([name]) => name.toLowerCase() === 'authorization')
    return entry?.[1] ?? null
  }

  const headers: Record<string, string> = init.headers
  return headers.Authorization ?? headers.authorization ?? null
}

const readFetchUrl = (input: string | URL | Request) => {
  if (typeof input === 'string') {
    return input
  }

  if (input instanceof URL) {
    return input.toString()
  }

  return input.url
}

describe('App auth persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverMock)
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    })
    globalThis.window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('preserves the pending resume prompt across a full App remount and suppresses raw bootstrap history until the user chooses', async () => {
    globalThis.window.localStorage.setItem(
      'hyundai_session_events',
      JSON.stringify({
        events: [
          { type: 'chat', role: 'user', text: 'performance vehicles', ts: Date.now() - 2_000 },
          { type: 'compare', vehicleIds: ['ioniq-5-n-2025', 'elantra-n-2026'], ts: Date.now() - 1_000 },
        ],
        lastActivityTs: Date.now(),
      }),
    )
    globalThis.window.localStorage.setItem(
      'hyundai_session_resume_snapshot',
      JSON.stringify({
        uiState: buildMergeGuestResponse().resume.lastUiState,
        lastActions: buildMergeGuestResponse().resume.lastActions,
      }),
    )

    const fetchCalls: Array<{ url: string; init?: RequestInit }> = []
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = readFetchUrl(input)
      fetchCalls.push({ url, init })

      if (url === '/api/health') {
        return mockJsonResponse({
          ok: true,
          body: {
            ok: true,
            provider: 'test',
            plannerProvider: 'heuristic',
            plannerModel: 'gpt-5.4',
            dimensions: 256,
            documentCount: 0,
          },
        })
      }

      if (url === '/api/auth/login') {
        return mockJsonResponse({ ok: true, body: { ok: true, accessToken: 'persisted-token' } })
      }

      if (url === '/api/auth/refresh') {
        return mockJsonResponse({
          ok: false,
          status: 500,
          body: { ok: false, message: 'refresh should not run when a stored access token exists' },
        })
      }

      if (url === '/api/session/merge-guest') {
        return mockJsonResponse({ ok: true, body: buildMergeGuestResponse() })
      }

      if (url === '/api/chat/bootstrap') {
        return mockJsonResponse({
          ok: true,
          body:
            readAuthorizationHeader(init) === 'Bearer persisted-token'
              ? buildAuthenticatedBootstrapResponse()
              : buildGuestBootstrapResponse(),
        })
      }

      if (url === '/api/chat/sync-state') {
        return mockJsonResponse({
          ok: true,
          body: { ok: true, conversation_id: 'conversation-user' },
        })
      }

      throw new Error(`Unhandled fetch: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    globalThis.window.history.replaceState({}, '', '/login')
    const { default: App } = await import('./App')
    const firstRender = render(
      <BrowserRouter>
        <App />
      </BrowserRouter>,
    )

    fireEvent.change(await screen.findByLabelText('Email'), {
      target: { value: 'owner@example.com' },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'Password12345A' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    await waitFor(() => {
      expect(globalThis.window.location.pathname).toBe('/')
    })

    expect(globalThis.window.localStorage.getItem('hyundai_access_token')).toBe('persisted-token')
    expect(globalThis.window.localStorage.getItem('hyundai_auth_session')).toBe('authenticated')

    firstRender.unmount()
    cleanup()

    const callCountBeforeRemount = fetchCalls.length
    vi.resetModules()

    globalThis.window.history.replaceState({}, '', '/')
    const { default: FreshApp } = await import('./App')
    render(
      <BrowserRouter>
        <FreshApp />
      </BrowserRouter>,
    )

    expect(globalThis.window.localStorage.getItem('hyundai_pending_session_resume')).toContain('performance features in vehicles')
    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Resume previous session' })).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai performance vehicles.')).toBeNull()
    expect(screen.queryByLabelText('Comparison view')).toBeNull()

    const remountCalls = fetchCalls.slice(callCountBeforeRemount)
    const remountBootstrapCall = remountCalls.find((call) => call.url === '/api/chat/bootstrap')
    expect(remountBootstrapCall).toBeTruthy()
    expect(readAuthorizationHeader(remountBootstrapCall?.init)).toBe('Bearer persisted-token')
    expect(remountCalls.some((call) => call.url === '/api/auth/refresh')).toBe(false)
  }, 10_000)

  it('keeps the restored comparison but suppresses raw bootstrap history after Continue looking and a full remount', async () => {
    globalThis.window.localStorage.setItem(
      'hyundai_pending_session_resume',
      JSON.stringify(buildMergeGuestResponse().resume),
    )

    const fetchCalls: Array<{ url: string; init?: RequestInit }> = []
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = readFetchUrl(input)
      fetchCalls.push({ url, init })

      if (url === '/api/health') {
        return mockJsonResponse({
          ok: true,
          body: {
            ok: true,
            provider: 'test',
            plannerProvider: 'heuristic',
            plannerModel: 'gpt-5.4',
            dimensions: 256,
            documentCount: 0,
          },
        })
      }

      if (url === '/api/chat/bootstrap') {
        return mockJsonResponse({
          ok: true,
          body: buildAuthenticatedBootstrapResponse(),
        })
      }

      if (url === '/api/chat/sync-state') {
        return mockJsonResponse({
          ok: true,
          body: { ok: true, conversation_id: 'conversation-user' },
        })
      }

      throw new Error(`Unhandled fetch: ${url}`)
    })

    vi.stubGlobal('fetch', fetchMock)

    globalThis.window.history.replaceState({}, '', '/')
    const { default: App } = await import('./App')
    const firstRender = render(
      <BrowserRouter>
        <App />
      </BrowserRouter>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Continue looking' }))

    expect(await screen.findByLabelText('Comparison view')).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai performance vehicles.')).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Meet HeyHyundai' })).toBeNull()
    expect(globalThis.window.localStorage.getItem('hyundai_pending_session_resume')).toBeNull()
    expect(globalThis.window.localStorage.getItem('hyundai_suppress_bootstrap_history')).toBe('true')

    firstRender.unmount()
    cleanup()

    const callCountBeforeRemount = fetchCalls.length
    vi.resetModules()

    const { default: FreshApp } = await import('./App')
    render(
      <BrowserRouter>
        <FreshApp />
      </BrowserRouter>,
    )

    expect(await screen.findByLabelText('Comparison view')).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai performance vehicles.')).toBeNull()
    expect(screen.queryByText('Looks like you were comparing the IONIQ 5 N and ELANTRA N - want to keep going with that?')).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Meet HeyHyundai' })).toBeNull()

    const remountCalls = fetchCalls.slice(callCountBeforeRemount)
    expect(remountCalls.some((call) => call.url === '/api/chat/bootstrap')).toBe(true)
  }, 10_000)
})