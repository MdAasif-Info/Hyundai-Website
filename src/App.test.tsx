// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BrowserRouter, MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { AgentTurnResponse, SessionBootstrapResponse } from '../shared/agent'
import type { SessionResumeData } from '../shared/sessionEvents'

const {
  mockFetchAgentTurn,
  mockFetchApiHealth,
  mockFetchCatalogSearch,
  mockFetchBootstrap,
  mockFetchMergeGuestSession,
  mockFetchSyncState,
  mockLogin,
  mockLogout,
  mockSignup,
} = vi.hoisted(() => ({
  mockFetchAgentTurn: vi.fn(),
  mockFetchApiHealth: vi.fn(),
  mockFetchCatalogSearch: vi.fn(),
  mockFetchBootstrap: vi.fn(),
  mockFetchMergeGuestSession: vi.fn(),
  mockFetchSyncState: vi.fn(),
  mockLogin: vi.fn(),
  mockLogout: vi.fn(),
  mockSignup: vi.fn(),
}))

vi.mock('./lib/searchApi', () => ({
  fetchAgentTurn: mockFetchAgentTurn,
  fetchApiHealth: mockFetchApiHealth,
  fetchCatalogSearch: mockFetchCatalogSearch,
  fetchBootstrap: mockFetchBootstrap,
  fetchMergeGuestSession: mockFetchMergeGuestSession,
  fetchSyncState: mockFetchSyncState,
}))

vi.mock('./lib/authClient', () => ({
  AuthClientError: class AuthClientError extends Error {
    errorCode: string

    constructor(errorCode = 'AUTH_UNKNOWN', message = 'Auth error') {
      super(message)
      this.errorCode = errorCode
    }
  },
  hasPersistedAuthSession: vi.fn().mockReturnValue(false),
  login: mockLogin,
  logout: mockLogout,
  signup: mockSignup,
}))

const renderApp = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <App />
    </MemoryRouter>,
  )

const renderAppAtRoute = (route: string) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <App />
    </MemoryRouter>,
  )

const renderAppInBrowserRouter = (route: string) => {
  globalThis.window.history.replaceState({}, '', route)

  return render(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  )
}

const buildBootstrapResponse = (overrides?: Partial<SessionBootstrapResponse>): SessionBootstrapResponse => ({
  ok: true,
  auth: {
    kind: 'guest',
    guest_session_id: 'guest-1',
  },
  conversation: {
    conversation_id: 'conversation-1',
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
  ...overrides,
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

const scrollIntoViewMock = vi.fn()

const buildSessionResumeData = (overrides?: Partial<SessionResumeData>): SessionResumeData => ({
  summary: 'You seemed interested in SUVs, particularly the TUCSON Hybrid.',
  extract: {
    vehicleIds: ['tucson-hybrid-2026'],
    comparedVehicleIds: ['tucson-hybrid-2026', 'tucson-phev-2026'],
    filtersApplied: ['SUVs'],
    buildAndPriceStarted: false,
    lastActivityTs: Date.now(),
  },
  lastUiState: {
    current_page: '/us/en/suvs',
    current_component: 'VehicleGrid',
    active_filters: { body_style: 'SUVs' },
    selected_vehicle: null,
    visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
    scroll_position: 0,
    sort_option: 'featured',
    comparison_vehicle_ids: [],
    highlighted_vehicle_id: 'tucson-hybrid-2026',
    open_modal: null,
  },
  lastActions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
  withinTtl: true,
  ...overrides,
})

describe('HeyHyundai welcome popup', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverMock)
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoViewMock,
    })
    globalThis.window.localStorage.clear()
    mockFetchAgentTurn.mockReset()
    mockFetchCatalogSearch.mockReset()
    mockFetchApiHealth.mockReset()
    mockFetchBootstrap.mockReset()
    mockFetchMergeGuestSession.mockReset()
    mockFetchSyncState.mockReset()
    mockLogin.mockReset()
    mockLogout.mockReset()
    mockSignup.mockReset()
    mockFetchApiHealth.mockResolvedValue({ provider: 'test', documentCount: 0 })
    mockFetchBootstrap.mockResolvedValue(buildBootstrapResponse())
    mockFetchMergeGuestSession.mockResolvedValue(buildSessionResumeData())
    mockFetchSyncState.mockResolvedValue({ ok: true, conversation_id: 'conversation-1' })
    mockLogin.mockResolvedValue(undefined)
    mockLogout.mockResolvedValue(undefined)
    mockSignup.mockResolvedValue(undefined)
    scrollIntoViewMock.mockReset()
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('shows the popup when the welcome flag is absent', async () => {
    const { container } = renderApp()

    await screen.findByRole('dialog', { name: 'Meet HeyHyundai' })

    const chatPanel = container.querySelector('.chat-panel')
    expect(chatPanel?.className).toContain('collapsed')
  })

  it('still shows the popup even when the legacy welcome flag is present', async () => {
    globalThis.window.localStorage.setItem('heyhyundai_welcome_seen', 'true')

    renderApp()

    expect(await screen.findByRole('dialog', { name: 'Meet HeyHyundai' })).toBeTruthy()
  })

  it('opens the chat panel when Try it out is clicked without persisting dismissal across refreshes', async () => {
    const { container } = renderApp()

    fireEvent.click(await screen.findByRole('button', { name: 'Try it out' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Meet HeyHyundai' })).toBeNull()
    })

    const chatPanel = container.querySelector('.chat-panel')
    expect(chatPanel?.className).toContain('expanded')

    cleanup()

    renderApp()

    expect(await screen.findByRole('dialog', { name: 'Meet HeyHyundai' })).toBeTruthy()
  })

  it('clears the input immediately and keeps removed chat copy out of the panel', async () => {
    let resolveAgentTurn: ((value: AgentTurnResponse) => void) | undefined

    mockFetchAgentTurn.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAgentTurn = resolve
        }),
    )

    renderApp()

    fireEvent.click(await screen.findByRole('button', { name: 'Try it out' }))

    const input = screen.getByLabelText('Chat with HeyHyundai') as HTMLTextAreaElement
    fireEvent.change(input, { target: { value: 'Show me Tucson' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(input.value).toBe('')
    expect(screen.getByText('Show me Tucson')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Ask HeyHyundai' })).toBeTruthy()
    expect(screen.queryByText('Ask about the lineup')).toBeNull()
    expect(screen.queryByText(/By messaging HeyHyundai/i)).toBeNull()
    expect(screen.queryByText(/Local retrieval preview/i)).toBeNull()
    expect(screen.queryByText(/pgvector preview/i)).toBeNull()

    expect(mockFetchAgentTurn).toHaveBeenCalledTimes(1)
    expect(mockFetchAgentTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: 'Show me Tucson',
        conversation_id: 'conversation-1',
        ui_state: expect.any(Object),
        last_actions: [],
        input_source: { type: 'free_text' },
      }),
    )
    expect((mockFetchAgentTurn.mock.calls[0]?.[0] as { history?: unknown }).history).toBeUndefined()

    if (resolveAgentTurn) {
      resolveAgentTurn({
        ok: true,
        conversation_id: 'conversation-test-1',
        intent: { type: 'vehicle_detail', vehicle_ids: ['tucson'] },
        ui_action: null,
        response: 'Showing Tucson details.',
        suggestions: [],
        usage: {
          planner: 'heuristic',
          input_tokens: null,
          output_tokens: null,
          estimated_cost_usd: null,
        },
        tools_called: [],
        retrieval: {
          sql_vehicle_ids: [],
          semantic_vehicle_ids: [],
        },
        validation: {
          status: 'passed',
          retries: 0,
          errors: [],
        },
      })
    }

    expect(await screen.findByText('Showing Tucson details.')).toBeTruthy()
  })

  it('renders the shared spec table and highlights the requested row for a single-vehicle spec query', async () => {
    mockFetchAgentTurn.mockResolvedValueOnce({
      ok: true,
      conversation_id: 'conversation-spec-1',
      intent: { type: 'answer_question', query: 'what is the horsepower on the tucson hybrid', vehicle_ids: ['tucson-hybrid-2026'] },
      ui_action: { type: 'update_vehicle_filters', filters: { ids: ['tucson-hybrid-2026'] } },
      response: 'Here is the horsepower for the 2026 TUCSON Hybrid.\n\n- Horsepower: 231 hp',
      highlighted_specs: ['horsepower'],
      suggestions: [],
      usage: {
        planner: 'heuristic',
        input_tokens: null,
        output_tokens: null,
        estimated_cost_usd: null,
      },
      tools_called: [],
      retrieval: {
        sql_vehicle_ids: ['tucson-hybrid-2026'],
        semantic_vehicle_ids: [],
      },
      validation: {
        status: 'passed',
        retries: 0,
        errors: [],
      },
    })

    renderApp()

    fireEvent.click(await screen.findByRole('button', { name: 'Try it out' }))
    fireEvent.change(screen.getByLabelText('Chat with HeyHyundai'), { target: { value: 'what is the horsepower on the tucson hybrid' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByRole('table', { name: 'Vehicle specs table' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: /TUCSON Hybrid/i })).toBeTruthy()
    const horsepowerRow = screen.getByText('Horsepower').closest('tr')
    expect(horsepowerRow?.className).toContain('comparison-table__row--highlighted')
  })

  it('falls back to the normal vehicle image/card view for a non-specific vehicle question', async () => {
    mockFetchAgentTurn.mockResolvedValueOnce({
      ok: true,
      conversation_id: 'conversation-overview-1',
      intent: { type: 'answer_question', query: 'tell me about the tucson hybrid', vehicle_ids: ['tucson-hybrid-2026'] },
      ui_action: { type: 'update_vehicle_filters', filters: { ids: ['tucson-hybrid-2026'] } },
      response: 'The TUCSON Hybrid is a compact SUV with strong efficiency and family-friendly packaging.',
      suggestions: [],
      usage: {
        planner: 'heuristic',
        input_tokens: null,
        output_tokens: null,
        estimated_cost_usd: null,
      },
      tools_called: [],
      retrieval: {
        sql_vehicle_ids: ['tucson-hybrid-2026'],
        semantic_vehicle_ids: [],
      },
      validation: {
        status: 'passed',
        retries: 0,
        errors: [],
      },
    })

    const { container } = renderApp()

    fireEvent.click(await screen.findByRole('button', { name: 'Try it out' }))
    fireEvent.change(screen.getByLabelText('Chat with HeyHyundai'), { target: { value: 'tell me about the tucson hybrid' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(await screen.findByText(/The TUCSON Hybrid is a compact SUV/i)).toBeTruthy()
    expect(screen.queryByRole('table', { name: 'Vehicle specs table' })).toBeNull()
    expect(container.querySelector('.vehicle-card')).toBeTruthy()
    expect(screen.getByAltText(/2026 TUCSON Hybrid/i)).toBeTruthy()
  })

  it('shows a loading state and blocks the normal chat experience until bootstrap resolves', async () => {
    let resolveBootstrap: ((value: SessionBootstrapResponse) => void) | undefined

    mockFetchBootstrap.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBootstrap = resolve
        }),
    )

    renderApp()

    expect(screen.getByLabelText('Loading saved conversation')).toBeTruthy()
    expect(screen.queryByLabelText('Chat with HeyHyundai')).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Meet HeyHyundai' })).toBeNull()

    resolveBootstrap?.(buildBootstrapResponse())

    expect(await screen.findByRole('dialog', { name: 'Meet HeyHyundai' })).toBeTruthy()
    expect(screen.getByLabelText('Chat with HeyHyundai')).toBeTruthy()
  })

  it('does not allow a turn submission before delayed bootstrap resolves and conversation_id exists', async () => {
    let resolveBootstrap: ((value: SessionBootstrapResponse) => void) | undefined

    mockFetchBootstrap.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBootstrap = resolve
        }),
    )

    renderApp()

    expect(screen.getByLabelText('Loading saved conversation')).toBeTruthy()
    expect(screen.queryByLabelText('Chat with HeyHyundai')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull()

    fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' })

    expect(mockFetchAgentTurn).not.toHaveBeenCalled()

    resolveBootstrap?.(buildBootstrapResponse())

    expect(await screen.findByLabelText('Chat with HeyHyundai')).toBeTruthy()
    expect(mockFetchAgentTurn).not.toHaveBeenCalled()
  })

  it('hydrates messages and prepends the resume greeting from bootstrap', async () => {
    mockFetchBootstrap.mockResolvedValue(
      buildBootstrapResponse({
        conversation: {
          conversation_id: 'conversation-1',
          messages: [
            { role: 'user', content: 'Show me SUVs' },
            { role: 'assistant', content: 'Showing Hyundai SUVs.' },
          ],
          ui_state: {
            current_page: '/us/en/suvs',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: null,
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: null,
            open_modal: null,
          },
          last_actions: [{ type: 'navigate', url: '/us/en/suvs' }],
          resume_greeting: 'Looks like you were browsing Hyundai SUVs - want to keep exploring those, or switch it up?',
        },
      }),
    )

    renderApp()

    expect(await screen.findByText('Looks like you were browsing Hyundai SUVs - want to keep exploring those, or switch it up?')).toBeTruthy()
    expect(screen.getByText('Show me SUVs')).toBeTruthy()
    expect(screen.getByText('Showing Hyundai SUVs.')).toBeTruthy()
  })

  it('renders an authenticated user resume greeting as the first chat message', async () => {
    mockFetchBootstrap.mockResolvedValueOnce(
      buildBootstrapResponse({
        auth: {
          kind: 'authenticated',
          user: {
            id: 'user-1',
            email: 'owner@example.com',
          },
        },
        conversation: {
          conversation_id: 'conversation-1',
          messages: [
            { role: 'user', content: 'Show me hybrids' },
            { role: 'assistant', content: 'Showing Hyundai hybrids.' },
          ],
          ui_state: {
            current_page: '/us/en/hybrid-and-ev',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'Hybrid and EV' },
            selected_vehicle: 'tucson-hybrid-2026',
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: 'tucson-hybrid-2026',
            open_modal: null,
          },
          last_actions: [
            { type: 'update_vehicle_filters', filters: { body_style: 'Hybrid and EV' }, highlight_vehicle_id: 'tucson-hybrid-2026' },
          ],
          resume_greeting: 'Looks like you were checking out the TUCSON Hybrid - want to continue with that, or explore something else?',
        },
      }),
    )

    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Looks like you were checking out the TUCSON Hybrid - want to continue with that, or explore something else?')).toBeTruthy()
    expect(screen.getByText('Show me hybrids')).toBeTruthy()
    expect(screen.getByText('Showing Hyundai hybrids.')).toBeTruthy()

    const messageBubbles = container.querySelectorAll('.message')
    expect(messageBubbles[0]?.textContent).toContain('Looks like you were checking out the TUCSON Hybrid')
  })

  it('prefers a specific detail route over a conflicting persisted snapshot on bootstrap', async () => {
    mockFetchBootstrap.mockResolvedValue(
      buildBootstrapResponse({
        conversation: {
          conversation_id: 'conversation-1',
          messages: [],
          ui_state: {
            current_page: '/us/en/suvs',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: null,
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: ['ioniq-5-2026', 'ioniq-6-2025'],
            highlighted_vehicle_id: 'ioniq-5-2026',
            open_modal: 'comparison',
          },
          last_actions: [{ type: 'compare_vehicles', vehicle_ids: ['ioniq-5-2026', 'ioniq-6-2025'] }],
          resume_greeting: null,
        },
      }),
    )

    renderAppAtRoute('/vehicles/tucson-phev-2026')

    expect(await screen.findByText('2026 TUCSON Plug-in Hybrid')).toBeTruthy()
    expect(screen.queryByText('Compare up to 3 Hyundai models')).toBeNull()
  })

  it('prefers a body-style route over a conflicting persisted snapshot on bootstrap', async () => {
    mockFetchBootstrap.mockResolvedValue(
      buildBootstrapResponse({
        conversation: {
          conversation_id: 'conversation-1',
          messages: [],
          ui_state: {
            current_page: '/vehicles/tucson-phev-2026',
            current_component: 'VehicleDetailPage',
            active_filters: {},
            selected_vehicle: 'tucson-phev-2026',
            visible_components: ['HeroNav', 'VehicleDetailPage', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: ['ioniq-5-2026', 'ioniq-6-2025'],
            highlighted_vehicle_id: 'tucson-phev-2026',
            open_modal: 'comparison',
          },
          last_actions: [{ type: 'compare_vehicles', vehicle_ids: ['ioniq-5-2026', 'ioniq-6-2025'] }],
          resume_greeting: null,
        },
      }),
    )

    renderAppAtRoute('/us/en/suvs')

    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()
    expect(screen.queryByLabelText('Comparison view')).toBeNull()
  })

  it('debounces rapid manual compare interactions into a single sync-state request with the final accumulated state', async () => {
    mockFetchBootstrap.mockResolvedValue(
      buildBootstrapResponse({
        conversation: {
          conversation_id: 'conversation-1',
          messages: [],
          ui_state: {
            current_page: '/us/en/suvs',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: null,
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: null,
            open_modal: null,
          },
          last_actions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
          resume_greeting: null,
        },
      }),
    )

    renderAppAtRoute('/us/en/suvs')

    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()

    vi.useFakeTimers()

    fireEvent.click(screen.getAllByRole('button', { name: 'Add to compare' })[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Add to compare' })[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Add to compare' })[0])

    expect(mockFetchSyncState).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1199)
    expect(mockFetchSyncState).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await Promise.resolve()

    expect(mockFetchSyncState).toHaveBeenCalledTimes(1)

    const payload = mockFetchSyncState.mock.calls[0]?.[0] as {
      conversation_id: string
      ui_action: { type: string; vehicle_ids: string[] }
      ui_state: { current_page: string; active_filters: { body_style?: string }; comparison_vehicle_ids: string[] }
      last_actions: Array<{ type: string; vehicle_ids?: string[] }>
    }

    expect(payload.conversation_id).toBe('conversation-1')
    expect(payload.ui_action.type).toBe('compare_vehicles')
    expect(payload.ui_action.vehicle_ids).toHaveLength(3)
    expect(payload.ui_state.current_page).toBe('/us/en/suvs')
    expect(payload.ui_state.active_filters).toEqual({ body_style: 'SUVs' })
    expect(payload.ui_state.comparison_vehicle_ids).toEqual(payload.ui_action.vehicle_ids)
    expect(payload.last_actions.at(-1)).toEqual(payload.ui_action)

    vi.useRealTimers()
  }, 10000)

  it('persists a manual detail-page visit as a vehicle-specific sync event while keeping navigate in last_actions', async () => {
    mockFetchBootstrap.mockResolvedValue(
      buildBootstrapResponse({
        conversation: {
          conversation_id: 'conversation-1',
          messages: [],
          ui_state: {
            current_page: '/us/en/suvs',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: null,
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: null,
            open_modal: null,
          },
          last_actions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
          resume_greeting: null,
        },
      }),
    )

    renderAppAtRoute('/us/en/suvs')

    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()

    vi.useFakeTimers()

    fireEvent.click(screen.getByRole('link', { name: 'TUCSON Plug-in Hybrid' }))

    await vi.advanceTimersByTimeAsync(1200)
    await Promise.resolve()

    expect(mockFetchSyncState).toHaveBeenCalledTimes(1)

    const payload = mockFetchSyncState.mock.calls[0]?.[0] as {
      conversation_id: string
      ui_action: { type: string; id: string }
      ui_state: { current_page: string; current_component: string; selected_vehicle: string | null; highlighted_vehicle_id: string | null }
      last_actions: Array<{ type: string; url?: string }>
    }

    expect(payload.conversation_id).toBe('conversation-1')
    expect(payload.ui_action).toEqual({ type: 'highlight_vehicle', id: 'tucson-phev-2026' })
    expect(payload.ui_state.current_page).toBe('/vehicles/tucson-phev-2026')
    expect(payload.ui_state.current_component).toBe('VehicleDetailPage')
    expect(payload.ui_state.selected_vehicle).toBe('tucson-phev-2026')
    expect(payload.ui_state.highlighted_vehicle_id).toBe('tucson-phev-2026')
    expect(payload.last_actions.at(-1)).toEqual({ type: 'navigate', url: '/vehicles/tucson-phev-2026' })

    vi.useRealTimers()
  }, 10000)

  it('persists an initial detail route after bootstrap when the saved conversation still points at a grid view', async () => {
    mockFetchBootstrap.mockResolvedValue(
      buildBootstrapResponse({
        conversation: {
          conversation_id: 'conversation-1',
          messages: [],
          ui_state: {
            current_page: '/us/en/sedans',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'Sedans' },
            selected_vehicle: null,
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: null,
            open_modal: null,
          },
          last_actions: [{ type: 'update_vehicle_filters', filters: { body_style: 'Sedans' } }],
          resume_greeting: 'Looks like you were checking out the SONATA Hybrid - want to continue with that, or explore something else?',
        },
      }),
    )

    renderAppAtRoute('/vehicles/sonata-hybrid-2026')

    expect(await screen.findByRole('heading', { name: '2026 SONATA Hybrid' })).toBeTruthy()

    await waitFor(() => {
      expect(mockFetchSyncState).toHaveBeenCalledTimes(1)
    }, { timeout: 3000 })

    const payload = mockFetchSyncState.mock.calls[0]?.[0] as {
      conversation_id: string
      ui_action: { type: string; id: string }
      ui_state: { current_page: string; current_component: string; selected_vehicle: string | null; highlighted_vehicle_id: string | null }
      last_actions: Array<{ type: string; url?: string }>
    }

    expect(payload.conversation_id).toBe('conversation-1')
    expect(payload.ui_action).toEqual({ type: 'highlight_vehicle', id: 'sonata-hybrid-2026' })
    expect(payload.ui_state.current_page).toBe('/vehicles/sonata-hybrid-2026')
    expect(payload.ui_state.current_component).toBe('VehicleDetailPage')
    expect(payload.ui_state.selected_vehicle).toBe('sonata-hybrid-2026')
    expect(payload.ui_state.highlighted_vehicle_id).toBe('sonata-hybrid-2026')
    expect(payload.last_actions.at(-1)).toEqual({ type: 'navigate', url: '/vehicles/sonata-hybrid-2026' })
  }, 10000)

  it('shows only the ResumePrompt after login resume and suppresses bootstrap resume/history messages', async () => {
    const resumeData = buildSessionResumeData()

    globalThis.window.localStorage.setItem(
      'hyundai_session_events',
      JSON.stringify({
        events: [{ type: 'chat', role: 'user', text: 'Show me SUVs', ts: Date.now() - 1000 }],
        lastActivityTs: Date.now(),
      }),
    )

    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [
              { role: 'user', content: 'Compare Tucson and Santa Fe' },
              { role: 'assistant', content: 'Comparing Tucson and Santa Fe.' },
            ],
            ui_state: resumeData.lastUiState ?? buildBootstrapResponse().conversation.ui_state,
            last_actions: resumeData.lastActions,
            resume_greeting: 'Looks like you were comparing the TUCSON Hybrid and TUCSON Plug-in Hybrid - want to keep going with that?',
          },
        }),
      )
    mockFetchMergeGuestSession.mockResolvedValueOnce(resumeData)

    const { container } = renderAppInBrowserRouter('/login')

    const emailInput = await screen.findByLabelText('Email')
    fireEvent.change(emailInput, { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByText(/Would you like to continue looking for that/)).toBeTruthy()
    expect(globalThis.window.location.pathname).toBe('/')
    expect(container.querySelectorAll('.resume-prompt')).toHaveLength(1)
    expect(screen.queryByRole('dialog', { name: 'Meet HeyHyundai' })).toBeNull()
    expect(screen.queryByText('Comparing Tucson and Santa Fe.')).toBeNull()
    expect(screen.queryByText(/Looks like you were comparing the TUCSON Hybrid/)).toBeNull()

    const assistantMessages = Array.from(container.querySelectorAll('.message-row.assistant .message.assistant'))
    expect(assistantMessages).toHaveLength(1)
    expect(assistantMessages[0]?.textContent).toContain('Welcome to HeyHyundai')
  })

  it('restores UI state on Continue looking without changing the current route', async () => {
    const resumeData = buildSessionResumeData({
      lastUiState: {
        current_page: '/us/en/suvs',
        current_component: 'VehicleGrid',
        active_filters: { body_style: 'SUVs' },
        selected_vehicle: null,
        visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: [],
        highlighted_vehicle_id: 'tucson-phev-2026',
        open_modal: null,
      },
      lastActions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
    })

    globalThis.window.localStorage.setItem(
      'hyundai_session_events',
      JSON.stringify({
        events: [{ type: 'chat', role: 'user', text: 'Show me SUVs', ts: Date.now() - 1000 }],
        lastActivityTs: Date.now(),
      }),
    )

    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [{ role: 'assistant', content: 'Showing Hyundai SUVs.' }],
            ui_state: resumeData.lastUiState ?? buildBootstrapResponse().conversation.ui_state,
            last_actions: resumeData.lastActions,
            resume_greeting: 'Looks like you were browsing Hyundai SUVs - want to keep exploring those, or switch it up?',
          },
        }),
      )
    mockFetchMergeGuestSession.mockResolvedValueOnce(resumeData)

    renderAppInBrowserRouter('/login')

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()
    expect(globalThis.window.location.pathname).toBe('/')

    const syncCallsBeforeContinue = mockFetchSyncState.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: 'Continue looking' }))

    expect(globalThis.window.location.pathname).toBe('/')
    expect(screen.queryByRole('button', { name: 'Continue looking' })).toBeNull()
    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai SUVs.')).toBeNull()
    await waitFor(() => {
      expect(mockFetchSyncState.mock.calls.length).toBeGreaterThan(syncCallsBeforeContinue)
    })
  })

  it('keeps bootstrap chat history suppressed after Continue looking and a refresh', async () => {
    const resumeData = buildSessionResumeData({
      lastUiState: {
        current_page: '/us/en/suvs',
        current_component: 'VehicleGrid',
        active_filters: { body_style: 'SUVs' },
        selected_vehicle: null,
        visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: [],
        highlighted_vehicle_id: 'tucson-hybrid-2026',
        open_modal: null,
      },
      lastActions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
    })

    const bootstrapWithHistory = buildBootstrapResponse({
      conversation: {
        conversation_id: 'conversation-2',
        messages: [{ role: 'assistant', content: 'Showing Hyundai SUVs.' }],
        ui_state: resumeData.lastUiState ?? buildBootstrapResponse().conversation.ui_state,
        last_actions: resumeData.lastActions,
        resume_greeting: 'Looks like you were browsing Hyundai SUVs - want to keep exploring those, or switch it up?',
      },
    })

    globalThis.window.localStorage.setItem('hyundai_pending_session_resume', JSON.stringify(resumeData))
    mockFetchBootstrap.mockImplementation(async () => bootstrapWithHistory)

    renderAppInBrowserRouter('/')

    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Continue looking' }))

    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai SUVs.')).toBeNull()

    cleanup()

    renderAppInBrowserRouter('/')

    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai SUVs.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continue looking' })).toBeNull()
  })

  it('treats direct free-text submit during a resume prompt like New chat', async () => {
    const resumeData = buildSessionResumeData()
    globalThis.window.localStorage.setItem('hyundai_pending_session_resume', JSON.stringify(resumeData))

    let resolveAgentTurn: ((value: AgentTurnResponse) => void) | undefined
    mockFetchAgentTurn.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAgentTurn = resolve
        }),
    )

    renderApp()

    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Chat with HeyHyundai'), {
      target: { value: 'Show me EVs instead' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Continue looking' })).toBeNull()
    })
    expect(globalThis.window.localStorage.getItem('hyundai_pending_session_resume')).toBeNull()

    expect(mockFetchAgentTurn).toHaveBeenCalledTimes(1)
    expect(mockFetchAgentTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: 'Show me EVs instead',
        input_source: { type: 'free_text' },
      }),
    )
    expect((mockFetchAgentTurn.mock.calls[0]?.[0] as { session_summary?: string }).session_summary).toBeUndefined()

    resolveAgentTurn?.({
      ok: true,
      conversation_id: 'conversation-test-2',
      intent: { type: 'search_results' },
      ui_action: null,
      response: 'Showing Hyundai EVs.',
      suggestions: [],
      usage: {
        planner: 'heuristic',
        input_tokens: null,
        output_tokens: null,
        estimated_cost_usd: null,
      },
      tools_called: [],
      retrieval: {
        sql_vehicle_ids: [],
        semantic_vehicle_ids: [],
      },
      validation: {
        status: 'passed',
        retries: 0,
        errors: [],
      },
    })

    expect(await screen.findByText(/Showing Hyundai EVs\./)).toBeTruthy()
  })

  it('resets server-persisted ui_state and last_actions on New chat so refresh does not replay stale UI actions', async () => {
    const resumeData = buildSessionResumeData({
      summary: 'You seemed interested in performance vehicles, particularly the IONIQ 5 N and ELANTRA N.',
      extract: {
        vehicleIds: [],
        comparedVehicleIds: ['ioniq-5-n-2025', 'elantra-n-2026'],
        filtersApplied: ['Performance'],
        buildAndPriceStarted: false,
        lastActivityTs: Date.now(),
      },
      lastUiState: {
        current_page: '/us/en',
        current_component: 'ComparisonComponent',
        active_filters: { body_style: 'Performance' },
        selected_vehicle: null,
        visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel', 'ComparisonComponent'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
        highlighted_vehicle_id: null,
        open_modal: 'comparison',
      },
      lastActions: [
        { type: 'update_vehicle_filters', filters: { body_style: 'Performance' } },
        { type: 'compare_vehicles', vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'] },
      ],
    })

    let currentBootstrap = buildBootstrapResponse({
      conversation: {
        conversation_id: 'conversation-2',
        messages: [
          { role: 'user', content: 'performance cars' },
          { role: 'assistant', content: 'Showing Hyundai performance cars.' },
        ],
        ui_state: resumeData.lastUiState ?? buildBootstrapResponse().conversation.ui_state,
        last_actions: resumeData.lastActions,
        resume_greeting: 'Looks like you were comparing the IONIQ 5 N and ELANTRA N - want to keep going with that?',
      },
    })

    globalThis.window.localStorage.setItem('hyundai_pending_session_resume', JSON.stringify(resumeData))
    mockFetchBootstrap.mockImplementation(async () => currentBootstrap)
    mockFetchSyncState.mockImplementation(async (payload) => {
      currentBootstrap = {
        ...currentBootstrap,
        conversation: {
          ...currentBootstrap.conversation,
          ui_state: payload.ui_state,
          last_actions: payload.last_actions,
        },
      }

      return {
        ok: true,
        conversation_id: payload.conversation_id ?? currentBootstrap.conversation.conversation_id,
      }
    })

    renderAppInBrowserRouter('/')

    expect(await screen.findByRole('button', { name: 'New chat' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))

    await waitFor(() => {
      expect(mockFetchSyncState).toHaveBeenCalledWith(
        expect.objectContaining({
          ui_action: null,
          ui_state: expect.objectContaining({
            current_page: '/us/en',
            current_component: 'VehicleGrid',
            active_filters: {},
            comparison_vehicle_ids: [],
            selected_vehicle: null,
            highlighted_vehicle_id: null,
            open_modal: null,
          }),
          last_actions: [],
        }),
      )
    })

    cleanup()

    renderAppInBrowserRouter('/')

    expect(await screen.findByRole('heading', { name: 'Cars, SUVs and EVs made simple.' })).toBeTruthy()
    expect(screen.queryByLabelText('Comparison view')).toBeNull()
    expect(screen.queryByText('Showing Hyundai performance cars.')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continue looking' })).toBeNull()
  })

  it('keeps a comparison hidden until Continue looking is chosen, then restores both compared vehicles', async () => {
    const resumeData = buildSessionResumeData({
      summary: 'You seemed interested in performance vehicles, particularly the IONIQ 5 N and ELANTRA N.',
      extract: {
        vehicleIds: [],
        comparedVehicleIds: ['ioniq-5-n-2025', 'elantra-n-2026'],
        filtersApplied: ['Performance'],
        buildAndPriceStarted: false,
        lastActivityTs: Date.now(),
      },
      lastUiState: {
        current_page: '/us/en',
        current_component: 'ComparisonComponent',
        active_filters: { body_style: 'Performance' },
        selected_vehicle: null,
        visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel', 'ComparisonComponent'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
        highlighted_vehicle_id: null,
        open_modal: 'comparison',
      },
      lastActions: [
        { type: 'update_vehicle_filters', filters: { body_style: 'Performance' } },
        { type: 'compare_vehicles', vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'] },
      ],
    })

    globalThis.window.localStorage.setItem(
      'hyundai_session_events',
      JSON.stringify({
        events: [
          { type: 'chat', role: 'user', text: 'performance cars', ts: Date.now() - 1000 },
          { type: 'ui_action', action: 'add_to_compare', target: 'ioniq-5-n-2025', ts: Date.now() - 900 },
          { type: 'ui_action', action: 'add_to_compare', target: 'elantra-n-2026', ts: Date.now() - 800 },
        ],
        lastActivityTs: Date.now(),
      }),
    )
    globalThis.window.localStorage.setItem(
      'hyundai_session_resume_snapshot',
      JSON.stringify({
        uiState: resumeData.lastUiState,
        lastActions: resumeData.lastActions,
      }),
    )

    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [
              { role: 'user', content: 'performance cars' },
              { role: 'assistant', content: 'Showing Hyundai performance cars.' },
            ],
            ui_state: resumeData.lastUiState ?? buildBootstrapResponse().conversation.ui_state,
            last_actions: resumeData.lastActions,
            resume_greeting: 'Looks like you were comparing the IONIQ 5 N and ELANTRA N - want to keep going with that?',
          },
        }),
      )
    mockFetchMergeGuestSession.mockResolvedValueOnce(resumeData)

    renderAppInBrowserRouter('/login')

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()
    expect(screen.queryByLabelText('Comparison view')).toBeNull()
    expect(screen.queryByText('Showing Hyundai performance cars.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Continue looking' }))

    expect(await screen.findByLabelText('Comparison view')).toBeTruthy()
    expect(screen.getAllByText('IONIQ 5 N').length).toBeGreaterThan(0)
    expect(screen.getAllByText('ELANTRA N').length).toBeGreaterThan(0)
    expect(screen.queryByText('performance cars')).toBeNull()
    expect(screen.queryByText('Showing Hyundai performance cars.')).toBeNull()
  })

  it('preserves the guest comparison snapshot when navigating into login before merge', async () => {
    const resumeData = buildSessionResumeData({
      summary: 'You seemed interested in performance vehicles, particularly the IONIQ 5 N and ELANTRA N.',
      extract: {
        vehicleIds: [],
        comparedVehicleIds: ['ioniq-5-n-2025', 'elantra-n-2026'],
        filtersApplied: ['Performance'],
        buildAndPriceStarted: false,
        lastActivityTs: Date.now(),
      },
      lastUiState: {
        current_page: '/us/en',
        current_component: 'ComparisonComponent',
        active_filters: { body_style: 'Performance' },
        selected_vehicle: null,
        visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel', 'ComparisonComponent'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
        highlighted_vehicle_id: null,
        open_modal: 'comparison',
      },
      lastActions: [
        { type: 'update_vehicle_filters', filters: { body_style: 'Performance' } },
        { type: 'compare_vehicles', vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'] },
      ],
    })

    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [
              { role: 'user', content: 'performance cars' },
              { role: 'assistant', content: 'Showing Hyundai performance cars.' },
            ],
            ui_state: resumeData.lastUiState ?? buildBootstrapResponse().conversation.ui_state,
            last_actions: resumeData.lastActions,
            resume_greeting: 'Looks like you were comparing the IONIQ 5 N and ELANTRA N - want to keep going with that?',
          },
        }),
      )
    mockFetchAgentTurn.mockResolvedValueOnce({
      ok: true,
      conversation_id: 'conversation-1',
      intent: { type: 'find_vehicles', filters: { body_style: 'Performance' } },
      ui_action: { type: 'update_vehicle_filters', filters: { body_style: 'Performance' } },
      response: 'Showing Hyundai Performance models.',
      suggestions: [],
      usage: {
        planner: 'heuristic',
        input_tokens: null,
        output_tokens: null,
        estimated_cost_usd: null,
      },
      tools_called: [],
      retrieval: {
        sql_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
        semantic_vehicle_ids: [],
      },
      validation: {
        status: 'passed',
        retries: 0,
        errors: [],
      },
    })
    mockFetchMergeGuestSession.mockResolvedValueOnce(resumeData)

    renderAppInBrowserRouter('/')

    fireEvent.click(await screen.findByRole('button', { name: 'Maybe later' }))
    fireEvent.click(screen.getByRole('button', { name: 'Performance' }))
    expect(await screen.findByRole('heading', { name: 'Performance' })).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: 'Add to compare' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Add to compare' }))
    fireEvent.click(screen.getByRole('button', { name: 'Compare selected' }))

    expect(await screen.findByLabelText('Comparison view')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Log in / Sign up' }))

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()
    expect(mockFetchMergeGuestSession).toHaveBeenCalledWith(
      expect.any(Array),
      undefined,
      expect.objectContaining({
        uiState: expect.objectContaining({
          active_filters: { body_style: 'Performance' },
          comparison_vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'],
          current_component: 'ComparisonComponent',
          open_modal: 'comparison',
        }),
        lastActions: expect.arrayContaining([
          { type: 'update_vehicle_filters', filters: { body_style: 'Performance' } },
          { type: 'compare_vehicles', vehicle_ids: ['ioniq-5-n-2025', 'elantra-n-2026'] },
        ]),
      }),
    )

    const mergedSnapshot = mockFetchMergeGuestSession.mock.calls.at(-1)?.[2]
    expect(mergedSnapshot?.lastActions).not.toEqual(
      expect.arrayContaining([{ type: 'navigate', url: '/login' }]),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Continue looking' }))

    expect(await screen.findByLabelText('Comparison view')).toBeTruthy()
    expect(screen.getAllByText('IONIQ 5 N').length).toBeGreaterThan(0)
    expect(screen.getAllByText('ELANTRA N').length).toBeGreaterThan(0)
  })

  it('restores UI state from lastActions when lastUiState is missing, without replaying chat history', async () => {
    const resumeData = buildSessionResumeData({
      lastUiState: null,
      lastActions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
    })

    globalThis.window.localStorage.setItem(
      'hyundai_session_events',
      JSON.stringify({
        events: [{ type: 'chat', role: 'user', text: 'Show me SUVs', ts: Date.now() - 1000 }],
        lastActivityTs: Date.now(),
      }),
    )

    globalThis.window.localStorage.setItem(
      'hyundai_session_resume_snapshot',
      JSON.stringify({
        uiState: null,
        lastActions: [{ type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } }],
      }),
    )

    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [{ role: 'assistant', content: 'Showing Hyundai SUVs.' }],
            ui_state: buildBootstrapResponse().conversation.ui_state,
            last_actions: [],
            resume_greeting: 'Looks like you were browsing Hyundai SUVs - want to keep exploring those, or switch it up?',
          },
        }),
      )
    mockFetchMergeGuestSession.mockResolvedValueOnce(resumeData)

    renderAppInBrowserRouter('/login')

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Continue looking' }))

    expect(globalThis.window.location.pathname).toBe('/')
    expect(await screen.findByRole('heading', { name: 'SUVs' })).toBeTruthy()
    expect(screen.queryByText('Showing Hyundai SUVs.')).toBeNull()
  })

  it('navigates back to the saved vehicle detail route on Continue looking', async () => {
    const resumeData = buildSessionResumeData({
      summary: 'You seemed interested in the SONATA Hybrid.',
      extract: {
        vehicleIds: ['sonata-hybrid-2026'],
        comparedVehicleIds: [],
        filtersApplied: ['Sedans'],
        buildAndPriceStarted: false,
        lastActivityTs: Date.now(),
      },
      lastUiState: {
        current_page: '/vehicles/sonata-hybrid-2026',
        current_component: 'VehicleDetailPage',
        active_filters: {},
        selected_vehicle: 'sonata-hybrid-2026',
        visible_components: ['HeroNav', 'VehicleDetailPage', 'ModalHost', 'ChatPanel'],
        scroll_position: 0,
        sort_option: 'featured',
        comparison_vehicle_ids: [],
        highlighted_vehicle_id: 'sonata-hybrid-2026',
        open_modal: null,
      },
      lastActions: [
        { type: 'navigate', url: '/vehicles/sonata-hybrid-2026' },
      ],
    })

    globalThis.window.localStorage.setItem(
      'hyundai_session_events',
      JSON.stringify({
        events: [
          { type: 'chat', role: 'user', text: 'Show me sedans', ts: Date.now() - 1000 },
          { type: 'ui_action', action: 'view_vehicle', target: 'sonata-hybrid-2026', ts: Date.now() - 900 },
        ],
        lastActivityTs: Date.now(),
      }),
    )

    globalThis.window.localStorage.setItem(
      'hyundai_session_resume_snapshot',
      JSON.stringify({
        uiState: resumeData.lastUiState,
        lastActions: resumeData.lastActions,
      }),
    )

    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [
              { role: 'user', content: 'Show me sedans' },
              { role: 'assistant', content: 'Opening the 2026 SONATA Hybrid.' },
            ],
            ui_state: resumeData.lastUiState,
            last_actions: resumeData.lastActions,
            resume_greeting: 'Looks like you were looking at the SONATA Hybrid - want to keep going with that?',
          },
        }),
      )
    mockFetchMergeGuestSession.mockResolvedValueOnce(resumeData)

    renderAppInBrowserRouter('/login')

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Continue looking' }))

    expect(globalThis.window.location.pathname).toBe('/vehicles/sonata-hybrid-2026')
    expect(await screen.findByText('2026 SONATA Hybrid')).toBeTruthy()
    expect(screen.queryByText('Opening the 2026 SONATA Hybrid.')).toBeNull()
  })

  it('derives a structured resume from bootstrap on repeat login and restores on Continue looking', async () => {
    mockFetchBootstrap
      .mockResolvedValueOnce(buildBootstrapResponse())
      .mockResolvedValueOnce(
        buildBootstrapResponse({
          auth: {
            kind: 'authenticated',
            user: {
              id: 'user-1',
              email: 'owner@example.com',
            },
          },
          conversation: {
            conversation_id: 'conversation-2',
            messages: [
              { role: 'user', content: 'Show me sedans' },
              { role: 'assistant', content: 'Showing Hyundai sedans now.' },
            ],
            ui_state: {
              current_page: '/vehicles/sonata-hybrid-2026',
              current_component: 'VehicleDetailPage',
              active_filters: {},
              selected_vehicle: 'sonata-hybrid-2026',
              visible_components: ['HeroNav', 'VehicleDetailPage', 'ModalHost', 'ChatPanel'],
              scroll_position: 0,
              sort_option: 'featured',
              comparison_vehicle_ids: [],
              highlighted_vehicle_id: 'sonata-hybrid-2026',
              open_modal: null,
            },
            last_actions: [
              { type: 'update_vehicle_filters', filters: { body_style: 'Sedans' } },
              { type: 'navigate', url: '/vehicles/sonata-hybrid-2026' },
            ],
            resume_greeting: 'Looks like you were checking out the SONATA Hybrid - want to continue with that, or explore something else?',
          },
        }),
      )

    renderAppInBrowserRouter('/login')

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'owner@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Password1234A' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }))

    expect(mockFetchMergeGuestSession).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Continue looking' })).toBeTruthy()
    expect(screen.getByText(/Looks like you were checking out the SONATA Hybrid\./)).toBeTruthy()
    expect(screen.queryByText('Show me sedans')).toBeNull()
    expect(screen.queryByText('Showing Hyundai sedans now.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Continue looking' }))

    expect(globalThis.window.location.pathname).toBe('/vehicles/sonata-hybrid-2026')
    expect(await screen.findByText('2026 SONATA Hybrid')).toBeTruthy()
  })
})