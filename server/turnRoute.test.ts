import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const state = {
    messagesByConversationId: new Map<string, Array<{ sender: 'user' | 'assistant'; content: string }>>(),
    conversationStateById: new Map<string, { uiState: Record<string, unknown>; lastActions: object[] }>(),
    conversationByGuestId: new Map<string, { id: string }>(),
    plannerResponseCount: 0,
    executeCalls: [] as Array<Record<string, unknown>>,
  }

  return {
    state,
    reset() {
      state.messagesByConversationId.clear()
      state.conversationStateById.clear()
      state.conversationByGuestId.clear()
      state.plannerResponseCount = 0
      state.executeCalls = []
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
      const existing = mocks.state.conversationByGuestId.get(key)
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

      const conversation = { id: `conversation-${mocks.state.conversationByGuestId.size + 1}` }
      mocks.state.conversationByGuestId.set(key, conversation)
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
    appendMessage: vi.fn(async (conversationId: string, sender: 'user' | 'assistant', content: string) => {
      const current = mocks.state.messagesByConversationId.get(conversationId) ?? []
      current.push({ sender, content })
      mocks.state.messagesByConversationId.set(conversationId, current)
      return { id: `${conversationId}-${current.length}`, conversationId, sender, content, createdAt: new Date().toISOString() }
    }),
    recordInteractionEvent: vi.fn(async () => ({ id: 'event-1', conversationId: 'conversation-1', eventType: 'navigate', payload: {}, createdAt: new Date().toISOString() })),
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
  executeAgentTurn: vi.fn(async (request: Record<string, unknown>) => {
    mocks.state.executeCalls.push(request)
    mocks.state.plannerResponseCount += 1
    return {
      ok: true,
      conversation_id: 'ephemeral-conversation',
      intent: { type: 'respond', query: request.prompt },
      ui_action: mocks.state.plannerResponseCount === 1 ? { type: 'navigate', url: '/us/en/suvs' } : null,
      response: `reply-${mocks.state.plannerResponseCount}`,
      suggestions: [],
      usage: null,
      tools_called: [],
      retrieval: { sql_vehicle_ids: [], semantic_vehicle_ids: [] },
      validation: { status: 'passed', retries: 0, errors: [] },
    }
  }),
}))

const extractCookie = (response: Response) => {
  const setCookie = response.headers.get('set-cookie')
  return setCookie ? setCookie.split(';', 1)[0] : ''
}

describe('/api/agent/turn persistence', () => {
  beforeEach(() => {
    mocks.reset()
  })

  afterEach(() => {
    vi.resetModules()
  })

  it('creates and reuses a guest-owned conversation and falls back to old request history when DB is empty', async () => {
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

      const firstResponse = await fetch(`${baseUrl}/api/agent/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Show me SUVs' }),
      })

      expect(firstResponse.ok).toBe(true)
      const firstPayload = await firstResponse.json() as { conversation_id: string; response: string }
      const guestCookie = extractCookie(firstResponse)

      expect(firstPayload.conversation_id).toBe('conversation-1')
      expect(firstPayload.response).toBe('reply-1')
      expect(mocks.state.executeCalls[0]?.history).toEqual([])

      const secondResponse = await fetch(`${baseUrl}/api/agent/turn`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guestCookie,
        },
        body: JSON.stringify({ prompt: 'Under $40k' }),
      })

      expect(secondResponse.ok).toBe(true)
      const secondPayload = await secondResponse.json() as { conversation_id: string; response: string }

      expect(secondPayload.conversation_id).toBe('conversation-1')
      expect(secondPayload.response).toBe('reply-2')
      expect(mocks.state.executeCalls[1]?.history).toEqual([
        { role: 'user', content: 'Show me SUVs' },
        { role: 'assistant', content: 'reply-1' },
      ])

      const thirdResponse = await fetch(`${baseUrl}/api/agent/turn`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Compare Tucson and Santa Fe',
          history: [
            { role: 'user', content: 'Show me SUVs' },
            { role: 'assistant', content: 'Showing SUVs.' },
          ],
          last_actions: [{ type: 'navigate', url: '/us/en/suvs' }],
        }),
      })

      expect(thirdResponse.ok).toBe(true)
      expect(mocks.state.executeCalls[2]?.history).toEqual([
        { role: 'user', content: 'Show me SUVs' },
        { role: 'assistant', content: 'Showing SUVs.' },
      ])

      mocks.state.conversationStateById.set('conversation-1', {
        uiState: {
          current_page: '/us/en/build',
          current_component: 'VehicleGrid',
          active_filters: { body_style: 'Sedans' },
          selected_vehicle: null,
          visible_components: ['VehicleGrid'],
          scroll_position: 0,
          comparison_vehicle_ids: [],
          highlighted_vehicle_id: null,
          open_modal: null,
        },
        lastActions: [{ type: 'navigate', url: '/us/en/build' }],
      })

      const fourthResponse = await fetch(`${baseUrl}/api/agent/turn`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guestCookie,
        },
        body: JSON.stringify({
          prompt: 'Show me SUVs again',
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
        }),
      })

      expect(fourthResponse.ok).toBe(true)
      expect(mocks.state.executeCalls[3]?.ui_state).toMatchObject({
        current_page: '/us/en/suvs',
        active_filters: { body_style: 'SUVs' },
      })
      expect(mocks.state.executeCalls[3]?.last_actions).toEqual([{ type: 'navigate', url: '/us/en/suvs' }])
    } finally {
      server.closeAllConnections?.()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    }
  }, 15000)
})