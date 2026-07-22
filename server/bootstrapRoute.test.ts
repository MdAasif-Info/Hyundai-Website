import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const state = {
    messagesByConversationId: new Map<string, Array<{ sender: 'user' | 'assistant'; content: string }>>(),
    conversationStateById: new Map<string, { uiState: Record<string, unknown>; lastActions: object[] }>(),
    latestEventByConversationId: new Map<string, { eventType: string; payload: Record<string, unknown> } | null>(),
    conversationByIdentity: new Map<string, { id: string }>(),
  }

  return {
    state,
    reset() {
      state.messagesByConversationId.clear()
      state.conversationStateById.clear()
      state.latestEventByConversationId.clear()
      state.conversationByIdentity.clear()
    },
  }
})

vi.mock('./storage.js', async () => {
  const actual = await vi.importActual<typeof import('./storage.js')>('./storage.js')

  return {
    ...actual,
    getHealth: vi.fn(async () => ({ ok: true, provider: 'mock', plannerProvider: 'heuristic', plannerModel: 'gpt-5.4', dimensions: 256, documentCount: 0 })),
    ingestVehicleCatalog: vi.fn(),
    searchVehicles: vi.fn(),
    searchVehiclesSql: vi.fn(),
    getOrCreateConversation: vi.fn(async (identity: { guestSessionId?: string; userId?: string }) => {
      const key = identity.userId ?? identity.guestSessionId ?? 'missing'
      const existing = mocks.state.conversationByIdentity.get(key)
      if (existing) {
        return {
          id: existing.id,
          identityType: identity.userId ? 'user' : 'guest',
          userId: identity.userId ?? null,
          guestSessionId: identity.guestSessionId ?? null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
        }
      }

      const conversation = { id: `conversation-${mocks.state.conversationByIdentity.size + 1}` }
      mocks.state.conversationByIdentity.set(key, conversation)
      return {
        id: conversation.id,
        identityType: identity.userId ? 'user' : 'guest',
        userId: identity.userId ?? null,
        guestSessionId: identity.guestSessionId ?? null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        lastActiveAt: new Date().toISOString(),
      }
    }),
    getConversationMessages: vi.fn(async (conversationId: string) =>
      (mocks.state.messagesByConversationId.get(conversationId) ?? []).map((message, index) => ({
        id: `${conversationId}-${index + 1}`,
        conversationId,
        sender: message.sender,
        content: message.content,
        createdAt: new Date().toISOString(),
      })),
    ),
    getConversationState: vi.fn(async (conversationId: string) => {
      const state = mocks.state.conversationStateById.get(conversationId)
      return state
        ? {
            conversationId,
            uiState: state.uiState,
            lastActions: state.lastActions,
            lastUiAction: state.lastActions.at(-1) ?? null,
            updatedAt: new Date().toISOString(),
          }
        : null
    }),
    findUserById: vi.fn(async () => null),
    getLatestInteractionEvent: vi.fn(async (conversationId: string) => {
      const event = mocks.state.latestEventByConversationId.get(conversationId)
      return event
        ? {
            id: `${conversationId}-event-1`,
            conversationId,
            eventType: event.eventType,
            payload: event.payload,
            createdAt: new Date().toISOString(),
          }
        : null
    }),
    appendMessage: vi.fn(),
    recordInteractionEvent: vi.fn(),
    upsertConversationState: vi.fn(),
  }
})

vi.mock('./agent/service.js', () => ({
  executeAgentTurn: vi.fn(),
}))

const extractCookie = (response: Response) => {
  const setCookie = response.headers.get('set-cookie')
  return setCookie ? setCookie.split(';', 1)[0] : ''
}

describe('/api/chat/bootstrap', () => {
  beforeEach(() => {
    mocks.reset()
  })

  afterEach(() => {
    vi.resetModules()
  })

  it('repairs a stale stored comparison state before returning uiState', async () => {
    const { createApp } = await import('./index.js')
    const app = createApp()
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const listeningServer = app.listen(0, () => resolve(listeningServer))
    })

    try {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('test server address unavailable')
      }

      const baseUrl = `http://127.0.0.1:${address.port}`
      const bootstrapSeedResponse = await fetch(`${baseUrl}/api/chat/bootstrap`)
      const guestCookie = extractCookie(bootstrapSeedResponse)

      mocks.state.conversationStateById.set('conversation-1', {
        uiState: {
          current_page: '/us/en',
          current_component: 'VehicleGrid',
          active_filters: {},
          selected_vehicle: null,
          visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
          scroll_position: 0,
          sort_option: 'featured',
          comparison_vehicle_ids: ['missing-vehicle-1'],
          highlighted_vehicle_id: null,
          open_modal: null,
        },
        lastActions: [{ type: 'compare_vehicles', vehicle_ids: ['missing-vehicle-1'] }],
      })
      mocks.state.latestEventByConversationId.set('conversation-1', {
        eventType: 'compare_vehicles',
        payload: { type: 'compare_vehicles', vehicle_ids: ['missing-vehicle-1'] },
      })
      mocks.state.messagesByConversationId.set('conversation-1', [
        { sender: 'user', content: 'Compare these' },
        { sender: 'assistant', content: 'Opening comparison.' },
      ])

      const response = await fetch(`${baseUrl}/api/chat/bootstrap`, {
        headers: { Cookie: guestCookie },
      })

      expect(response.ok).toBe(true)
      const payload = await response.json() as {
        ok: boolean
        auth: { kind: 'guest'; guest_session_id: string }
        conversation: {
          conversation_id: string
          messages: Array<{ role: string; content: string }>
          ui_state: { current_component: string; open_modal: string | null }
          last_actions: Array<{ type: string }>
          resume_greeting: string | null
        }
      }

      expect(payload.ok).toBe(true)
      expect(payload.auth.kind).toBe('guest')
      expect(payload.auth.guest_session_id).toBeTruthy()
      expect(payload.conversation.conversation_id).toBe('conversation-1')
      expect(payload.conversation.messages).toEqual([
        { role: 'user', content: 'Compare these' },
        { role: 'assistant', content: 'Opening comparison.' },
      ])
      expect(payload.conversation.ui_state.current_component).toBe('ComparisonComponent')
      expect(payload.conversation.ui_state.open_modal).toBe('comparison')
      expect(payload.conversation.last_actions).toEqual([{ type: 'open_modal', name: 'comparison' }])
      expect(payload.conversation.resume_greeting).toBe('Looks like you were comparing a few Hyundai vehicles - want to keep going with that?')
    } finally {
      server.closeAllConnections?.()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  }, 15000)

  it('repairs a stale stored highlight state to a valid fallback vehicle before returning uiState', async () => {
    const { createApp } = await import('./index.js')
    const app = createApp()
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const listeningServer = app.listen(0, () => resolve(listeningServer))
    })

    try {
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('test server address unavailable')
      }

      const baseUrl = `http://127.0.0.1:${address.port}`
      const bootstrapSeedResponse = await fetch(`${baseUrl}/api/chat/bootstrap`)
      const guestCookie = extractCookie(bootstrapSeedResponse)

      mocks.state.conversationStateById.set('conversation-1', {
        uiState: {
          current_page: '/us/en/suvs',
          current_component: 'VehicleGrid',
          active_filters: { body_style: 'SUVs' },
          selected_vehicle: 'missing-vehicle-1',
          visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
          scroll_position: 0,
          sort_option: 'featured',
          comparison_vehicle_ids: [],
          highlighted_vehicle_id: 'missing-vehicle-1',
          open_modal: null,
        },
        lastActions: [{ type: 'highlight_vehicle', id: 'missing-vehicle-1' }],
      })
      mocks.state.latestEventByConversationId.set('conversation-1', {
        eventType: 'highlight_vehicle',
        payload: { type: 'highlight_vehicle', id: 'missing-vehicle-1' },
      })
      mocks.state.messagesByConversationId.set('conversation-1', [
        { sender: 'user', content: 'Show me this one' },
        { sender: 'assistant', content: 'Highlighting it now.' },
      ])

      const response = await fetch(`${baseUrl}/api/chat/bootstrap`, {
        headers: { Cookie: guestCookie },
      })

      expect(response.ok).toBe(true)
      const payload = await response.json() as {
        ok: boolean
        auth: { kind: 'guest'; guest_session_id: string }
        conversation: {
          conversation_id: string
          ui_state: { current_component: string; highlighted_vehicle_id: string | null; selected_vehicle: string | null }
          last_actions: Array<{ type: string; highlight_vehicle_id?: string; filters?: { body_style?: string } }>
          resume_greeting: string | null
        }
      }

      expect(payload.ok).toBe(true)
      expect(payload.conversation.conversation_id).toBe('conversation-1')
      expect(payload.conversation.ui_state.current_component).toBe('VehicleGrid')
      expect(payload.conversation.ui_state.highlighted_vehicle_id).toBe('tucson-hybrid-2026')
      expect(payload.conversation.ui_state.selected_vehicle).toBe('tucson-hybrid-2026')
      expect(payload.conversation.last_actions).toEqual([
        {
          type: 'update_vehicle_filters',
          filters: { body_style: 'SUVs' },
          highlight_vehicle_id: 'tucson-hybrid-2026',
        },
      ])
      expect(payload.conversation.resume_greeting).toBe('Looks like you were checking out the TUCSON Hybrid - want to continue with that, or explore something else?')
    } finally {
      server.closeAllConnections?.()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  }, 15000)
})