import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const poolQuery = vi.fn()
  const clientQuery = vi.fn()
  const clientRelease = vi.fn()
  const poolEnd = vi.fn()
  const poolConnect = vi.fn(async () => ({
    query: clientQuery,
    release: clientRelease,
  }))

  return {
    poolQuery,
    clientQuery,
    clientRelease,
    poolEnd,
    poolConnect,
  }
})

vi.mock('node:fs/promises', () => ({
  readFile: vi.fn().mockResolvedValue(''),
}))

vi.mock('@neondatabase/serverless', () => ({
  Pool: vi.fn(() => ({
    query: mocks.poolQuery,
    connect: mocks.poolConnect,
    end: mocks.poolEnd,
    on: vi.fn(),
  })),
  neonConfig: {},
}))

vi.mock('ws', () => ({ WebSocket: vi.fn() }))

vi.mock('./config.js', () => ({
  getConfig: () => ({
    databaseUrl: 'postgres://test',
    embeddingDimensions: 1536,
    embeddingProvider: 'mock',
    plannerProvider: 'heuristic',
    plannerModel: 'gpt-5.4',
  }),
}))

vi.mock('./embeddings.js', () => ({
  createEmbedding: vi.fn(),
  vectorLiteral: vi.fn(),
}))

const loadStorage = async () => import('./storage.js')

describe('conversation storage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.poolQuery.mockResolvedValue({ rows: [] })
    mocks.clientQuery.mockResolvedValue({ rows: [] })
  })

  it('getOrCreateConversation upserts a single guest conversation by guest_session_id', async () => {
    mocks.poolQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'conversation-guest-1',
            identity_type: 'guest',
            user_id: null,
            guest_session_id: 'guest-1',
            created_at: '2025-01-01T00:00:00.000Z',
            updated_at: '2025-01-01T00:00:00.000Z',
            last_active_at: '2025-01-01T00:00:00.000Z',
          },
        ],
      })

    const { getOrCreateConversation } = await loadStorage()
    const conversation = await getOrCreateConversation({ guestSessionId: 'guest-1' })

    expect(conversation).toMatchObject({
      id: 'conversation-guest-1',
      identityType: 'guest',
      guestSessionId: 'guest-1',
      userId: null,
    })

    expect(mocks.poolQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('insert into guest_sessions'),
      ['guest-1', null],
    )
    expect(mocks.poolQuery).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('on conflict (guest_session_id) where guest_session_id is not null'),
      expect.arrayContaining([expect.any(String), 'guest-1']),
    )
  })

  it('reparentGuestConversation keeps the newest snapshot while merging guest data into the existing user conversation', async () => {
    mocks.poolQuery.mockResolvedValueOnce({ rows: [] })

    mocks.clientQuery
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'guest-conversation',
            identity_type: 'guest',
            user_id: null,
            guest_session_id: 'guest-1',
            created_at: '2025-01-01T00:00:00.000Z',
            updated_at: '2025-01-01T00:00:00.000Z',
            last_active_at: '2025-01-01T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'user-conversation',
            identity_type: 'user',
            user_id: 'user-1',
            guest_session_id: null,
            created_at: '2025-01-02T00:00:00.000Z',
            updated_at: '2025-01-02T00:00:00.000Z',
            last_active_at: '2025-01-02T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            conversation_id: 'guest-conversation',
            ui_state: { current_page: '/us/en/suvs' },
            last_actions: [{ type: 'navigate', url: '/us/en/suvs' }],
            last_ui_action: { type: 'navigate', url: '/us/en/suvs' },
            updated_at: '2025-01-03T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            conversation_id: 'user-conversation',
            ui_state: { current_page: '/us/en/build' },
            last_actions: [{ type: 'open_modal', name: 'comparison' }],
            last_ui_action: { type: 'open_modal', name: 'comparison' },
            updated_at: '2025-01-04T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'user-conversation',
            identity_type: 'user',
            user_id: 'user-1',
            guest_session_id: null,
            created_at: '2025-01-02T00:00:00.000Z',
            updated_at: '2025-01-04T00:00:00.000Z',
            last_active_at: '2025-01-04T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce(undefined)

    const { reparentGuestConversation } = await loadStorage()
    const conversation = await reparentGuestConversation('guest-1', 'user-1')

    expect(conversation).toMatchObject({
      id: 'user-conversation',
      identityType: 'user',
      userId: 'user-1',
      guestSessionId: null,
    })

    expect(mocks.clientQuery).toHaveBeenNthCalledWith(1, 'begin')
    expect(mocks.clientQuery).toHaveBeenCalledWith(
      expect.stringContaining('update conversation_messages'),
      ['user-conversation', 'guest-conversation'],
    )
    expect(mocks.clientQuery).toHaveBeenCalledWith(
      expect.stringContaining('update ui_interaction_events'),
      ['user-conversation', 'guest-conversation'],
    )
    expect(mocks.clientQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('insert into conversation_state'),
      expect.any(Array),
    )
    expect(mocks.clientQuery).toHaveBeenCalledWith(
      expect.stringContaining('delete from conversations where id = $1'),
      ['guest-conversation'],
    )
    expect(mocks.clientQuery).toHaveBeenLastCalledWith('commit')
    expect(mocks.clientRelease).toHaveBeenCalledTimes(1)
  })

  it('reparentGuestConversation uses the guest snapshot when it is newer or when the user has no snapshot', async () => {
    mocks.poolQuery.mockResolvedValueOnce({ rows: [] })

    mocks.clientQuery
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'guest-conversation',
            identity_type: 'guest',
            user_id: null,
            guest_session_id: 'guest-1',
            created_at: '2025-01-01T00:00:00.000Z',
            updated_at: '2025-01-01T00:00:00.000Z',
            last_active_at: '2025-01-01T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'user-conversation',
            identity_type: 'user',
            user_id: 'user-1',
            guest_session_id: null,
            created_at: '2025-01-02T00:00:00.000Z',
            updated_at: '2025-01-02T00:00:00.000Z',
            last_active_at: '2025-01-02T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            conversation_id: 'guest-conversation',
            ui_state: { current_page: '/us/en/suvs' },
            last_actions: [{ type: 'navigate', url: '/us/en/suvs' }],
            last_ui_action: { type: 'navigate', url: '/us/en/suvs' },
            updated_at: '2025-01-05T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'user-conversation',
            identity_type: 'user',
            user_id: 'user-1',
            guest_session_id: null,
            created_at: '2025-01-02T00:00:00.000Z',
            updated_at: '2025-01-05T00:00:00.000Z',
            last_active_at: '2025-01-05T00:00:00.000Z',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'user-conversation',
            identity_type: 'user',
            user_id: 'user-1',
            guest_session_id: null,
            created_at: '2025-01-02T00:00:00.000Z',
            updated_at: '2025-01-05T00:00:00.000Z',
            last_active_at: '2025-01-05T00:00:00.000Z',
          },
        ],
      })

    const { reparentGuestConversation } = await loadStorage()
    await reparentGuestConversation('guest-1', 'user-1')

    expect(mocks.clientQuery).toHaveBeenCalledWith(
      expect.stringContaining('insert into conversation_state'),
      [
        'user-conversation',
        JSON.stringify({ current_page: '/us/en/suvs' }),
        JSON.stringify([{ type: 'navigate', url: '/us/en/suvs' }]),
        JSON.stringify({ type: 'navigate', url: '/us/en/suvs' }),
      ],
    )
  })
})