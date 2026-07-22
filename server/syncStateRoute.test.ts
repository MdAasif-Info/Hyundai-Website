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
    appendMessage: vi.fn(async (conversationId: string, sender: 'user' | 'assistant', content: string) => {
      const current = mocks.state.messagesByConversationId.get(conversationId) ?? []
      current.push({ sender, content })
      mocks.state.messagesByConversationId.set(conversationId, current)
      return { id: `${conversationId}-${current.length}`, conversationId, sender, content, createdAt: new Date().toISOString() }
    }),
    recordInteractionEvent: vi.fn(async (conversationId: string, eventType: string, payload: Record<string, unknown>) => {
      mocks.state.latestEventByConversationId.set(conversationId, { eventType, payload })
      return { id: `${conversationId}-event-1`, conversationId, eventType, payload, createdAt: new Date().toISOString() }
    }),
    upsertConversationState: vi.fn(async (conversationId: string, uiState: Record<string, unknown>, lastActions: object[]) => {
      mocks.state.conversationStateById.set(conversationId, { uiState, lastActions })
      return {
        conversationId,
        uiState,
        lastActions,
        lastUiAction: lastActions.at(-1) ?? null,
        updatedAt: new Date().toISOString(),
      }
    }),
  }
})

vi.mock('./agent/service.js', () => ({
  executeAgentTurn: vi.fn(async () => ({
    ok: true,
    conversation_id: 'ephemeral-conversation',
    intent: { type: 'filter_vehicles' },
    ui_action: { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
    response: 'Showing Hyundai SUVs.',
    suggestions: [],
    usage: null,
    tools_called: [],
    retrieval: { sql_vehicle_ids: [], semantic_vehicle_ids: [] },
    validation: { status: 'passed', retries: 0, errors: [] },
  })),
}))

const extractCookie = (response: Response) => {
  const setCookie = response.headers.get('set-cookie')
  return setCookie ? setCookie.split(';', 1)[0] : ''
}

describe('/api/chat/sync-state', () => {
  beforeEach(() => {
    mocks.reset()
  })

  afterEach(() => {
    vi.resetModules()
  })

  it('lets a later manual comparison override an earlier chat-driven filter for bootstrap resume', async () => {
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

      const turnResponse = await fetch(`${baseUrl}/api/agent/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Show me SUVs' }),
      })

      expect(turnResponse.ok).toBe(true)
      const turnPayload = await turnResponse.json() as { conversation_id: string }
      const guestCookie = extractCookie(turnResponse)

      const detailSyncResponse = await fetch(`${baseUrl}/api/chat/sync-state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guestCookie,
        },
        body: JSON.stringify({
          conversation_id: turnPayload.conversation_id,
          ui_action: null,
          ui_state: {
            current_page: '/vehicles/tucson-phev-2026',
            current_component: 'VehicleDetailPage',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: 'tucson-phev-2026',
            visible_components: ['HeroNav', 'VehicleDetailPage', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: 'tucson-phev-2026',
            open_modal: null,
          },
          last_actions: [
            { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
            { type: 'navigate', url: '/vehicles/tucson-phev-2026' },
          ],
        }),
      })

      expect(detailSyncResponse.ok).toBe(true)

      const compareSyncResponse = await fetch(`${baseUrl}/api/chat/sync-state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guestCookie,
        },
        body: JSON.stringify({
          conversation_id: turnPayload.conversation_id,
          ui_action: {
            type: 'compare_vehicles',
            vehicle_ids: ['tucson-phev-2026', 'santa-fe-hybrid-2026'],
          },
          ui_state: {
            current_page: '/us/en/suvs',
            current_component: 'VehicleGrid',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: 'tucson-phev-2026',
            visible_components: ['HeroNav', 'VehicleGrid', 'FilterBar', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: ['tucson-phev-2026', 'santa-fe-hybrid-2026'],
            highlighted_vehicle_id: 'tucson-phev-2026',
            open_modal: null,
          },
          last_actions: [
            { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
            { type: 'navigate', url: '/vehicles/tucson-phev-2026' },
            { type: 'compare_vehicles', vehicle_ids: ['tucson-phev-2026', 'santa-fe-hybrid-2026'] },
          ],
        }),
      })

      expect(compareSyncResponse.ok).toBe(true)

      const bootstrapResponse = await fetch(`${baseUrl}/api/chat/bootstrap`, {
        headers: { Cookie: guestCookie },
      })

      expect(bootstrapResponse.ok).toBe(true)
      const bootstrapPayload = await bootstrapResponse.json() as {
        ok: boolean
        conversation: {
          conversation_id: string
          ui_state: { comparison_vehicle_ids: string[]; selected_vehicle: string | null }
          last_actions: Array<{ type: string; vehicle_ids?: string[] }>
          resume_greeting: string | null
        }
      }

      expect(bootstrapPayload.ok).toBe(true)
      expect(bootstrapPayload.conversation.conversation_id).toBe(turnPayload.conversation_id)
      expect(bootstrapPayload.conversation.ui_state.comparison_vehicle_ids).toEqual(['tucson-phev-2026', 'santa-fe-hybrid-2026'])
      expect(bootstrapPayload.conversation.ui_state.selected_vehicle).toBe('tucson-phev-2026')
      expect(bootstrapPayload.conversation.last_actions.at(-1)).toEqual({
        type: 'compare_vehicles',
        vehicle_ids: ['tucson-phev-2026', 'santa-fe-hybrid-2026'],
      })
      expect(bootstrapPayload.conversation.resume_greeting).toBe(
        'Looks like you were comparing the TUCSON Plug-in Hybrid and SANTA FE Hybrid - want to keep going with that?',
      )
    } finally {
      server.closeAllConnections?.()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  }, 15000)

  it('uses a later manual detail-page visit to override an older event for bootstrap resume', async () => {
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

      const turnResponse = await fetch(`${baseUrl}/api/agent/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Show me SUVs' }),
      })

      expect(turnResponse.ok).toBe(true)
      const turnPayload = await turnResponse.json() as { conversation_id: string }
      const guestCookie = extractCookie(turnResponse)

      const detailSyncResponse = await fetch(`${baseUrl}/api/chat/sync-state`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guestCookie,
        },
        body: JSON.stringify({
          conversation_id: turnPayload.conversation_id,
          ui_action: {
            type: 'highlight_vehicle',
            id: 'tucson-hybrid-2026',
          },
          ui_state: {
            current_page: '/vehicles/tucson-hybrid-2026',
            current_component: 'VehicleDetailPage',
            active_filters: { body_style: 'SUVs' },
            selected_vehicle: 'tucson-hybrid-2026',
            visible_components: ['HeroNav', 'VehicleDetailPage', 'ModalHost', 'ChatPanel'],
            scroll_position: 0,
            sort_option: 'featured',
            comparison_vehicle_ids: [],
            highlighted_vehicle_id: 'tucson-hybrid-2026',
            open_modal: null,
          },
          last_actions: [
            { type: 'update_vehicle_filters', filters: { body_style: 'SUVs' } },
            { type: 'navigate', url: '/vehicles/tucson-hybrid-2026' },
          ],
        }),
      })

      expect(detailSyncResponse.ok).toBe(true)

      const bootstrapResponse = await fetch(`${baseUrl}/api/chat/bootstrap`, {
        headers: { Cookie: guestCookie },
      })

      expect(bootstrapResponse.ok).toBe(true)
      const bootstrapPayload = await bootstrapResponse.json() as {
        ok: boolean
        conversation: {
          conversation_id: string
          ui_state: { current_page: string; selected_vehicle: string | null; highlighted_vehicle_id: string | null }
          last_actions: Array<{ type: string; url?: string }>
          resume_greeting: string | null
        }
      }

      expect(bootstrapPayload.ok).toBe(true)
      expect(bootstrapPayload.conversation.conversation_id).toBe(turnPayload.conversation_id)
      expect(bootstrapPayload.conversation.ui_state.current_page).toBe('/vehicles/tucson-hybrid-2026')
      expect(bootstrapPayload.conversation.ui_state.selected_vehicle).toBe('tucson-hybrid-2026')
      expect(bootstrapPayload.conversation.ui_state.highlighted_vehicle_id).toBe('tucson-hybrid-2026')
      expect(bootstrapPayload.conversation.last_actions.at(-1)).toEqual({
        type: 'navigate',
        url: '/vehicles/tucson-hybrid-2026',
      })
      expect(bootstrapPayload.conversation.resume_greeting).toBe(
        'Looks like you were checking out the TUCSON Hybrid - want to continue with that, or explore something else?',
      )
    } finally {
      server.closeAllConnections?.()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  }, 15000)
})