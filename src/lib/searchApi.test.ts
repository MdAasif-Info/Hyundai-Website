import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./authClient', () => ({
  getAccessToken: vi.fn(),
  hasPersistedAuthSession: vi.fn(),
  refreshAccessToken: vi.fn(),
}))

import { getAccessToken, hasPersistedAuthSession, refreshAccessToken } from './authClient'
import { authedFetch, fetchAgentTurn, fetchBootstrap, fetchCatalogSearch } from './searchApi'

const mockedGetAccessToken = vi.mocked(getAccessToken)
const mockedHasPersistedAuthSession = vi.mocked(hasPersistedAuthSession)
const mockedRefreshAccessToken = vi.mocked(refreshAccessToken)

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

describe('fetchCatalogSearch', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    mockedGetAccessToken.mockReset()
    mockedHasPersistedAuthSession.mockReset()
    mockedRefreshAccessToken.mockReset()
  })

  it('fills in collections when the API omits them', async () => {
    mockedGetAccessToken.mockReturnValue(null)
    mockedHasPersistedAuthSession.mockReturnValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          summary: 'summary',
          hits: [
            {
              id: 'venue-2026',
              year: 2026,
              model: 'VENUE',
              category: 'SUVs',
              powertrain: 'Subcompact SUV',
              msrp: 20550,
              shownPrice: 22825,
              href: 'https://www.hyundaiusa.com/us/en/vehicles/venue',
              blurb: 'Entry-point SUV.',
              color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
              score: 0.42,
              searchDocument: 'venue suv',
            },
          ],
        }),
      }),
    )

    const response = await fetchCatalogSearch('suvs', 4)

    expect(response.hits[0]?.collections).toEqual(['SUVs'])
  })

  it('retries exactly once after a 401 auth error when refresh succeeds', async () => {
    mockedGetAccessToken
      .mockReturnValueOnce('expired-token')
      .mockReturnValueOnce('fresh-token')
    mockedRefreshAccessToken.mockResolvedValue(true)
    mockedHasPersistedAuthSession.mockReturnValue(false)

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        mockJsonResponse({
          ok: false,
          status: 401,
          body: {
            ok: false,
            errorCode: 'AUTH_TOKEN_EXPIRED',
            message: 'access token expired',
          },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          ok: true,
          body: { ok: true, accessToken: 'final-token' },
        }),
      )

    vi.stubGlobal('fetch', fetchMock)

    const response = await authedFetch('/api/auth-protected', { method: 'POST' })

    expect(response.ok).toBe(true)
    expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/auth-protected',
      expect.objectContaining({
        method: 'POST',
        headers: expect.any(Headers),
      }),
    )
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers instanceof Headers).toBe(true)
    expect(((fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Headers).get('Authorization')).toBe('Bearer expired-token')
    expect(((fetchMock.mock.calls[1]?.[1] as RequestInit).headers as Headers).get('Authorization')).toBe('Bearer fresh-token')
  })

  it('does not retry a second time after refresh if the retried request is still unauthorized', async () => {
    mockedGetAccessToken
      .mockReturnValueOnce('expired-token')
      .mockReturnValueOnce('fresh-token')
    mockedRefreshAccessToken.mockResolvedValue(true)
    mockedHasPersistedAuthSession.mockReturnValue(false)

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        mockJsonResponse({
          ok: false,
          status: 401,
          body: {
            ok: false,
            errorCode: 'AUTH_TOKEN_EXPIRED',
            message: 'access token expired',
          },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          ok: false,
          status: 401,
          body: {
            ok: false,
            errorCode: 'AUTH_TOKEN_INVALID',
            message: 'invalid access token',
          },
        }),
      )

    vi.stubGlobal('fetch', fetchMock)

    const response = await authedFetch('/api/auth-protected')

    expect(response.ok).toBe(false)
    expect(response.status).toBe(401)
    expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('attaches the current bearer token to agent turn requests without changing the payload shape', async () => {
    mockedGetAccessToken.mockReturnValue('bearer-token')
    mockedHasPersistedAuthSession.mockReturnValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse({
          ok: true,
          body: {
            ok: true,
            conversation_id: 'conversation-1',
            intent: { type: 'respond' },
            ui_action: null,
            response: 'hello',
            suggestions: [],
            usage: null,
            tools_called: [],
            retrieval: { sql_vehicle_ids: [], semantic_vehicle_ids: [] },
            validation: { status: 'passed', retries: 0, errors: [] },
          },
        }),
      ),
    )

    const payload = {
      prompt: 'Show me SUVs',
      history: [{ role: 'user' as const, content: 'previous' }],
      last_actions: [{ type: 'navigate' as const, url: '/us/en/suvs' }],
    }

    await fetchAgentTurn(payload)

    const fetchMock = vi.mocked(fetch)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/agent/turn',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(payload),
        headers: expect.any(Headers),
      }),
    )
    expect(((fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Headers).get('Authorization')).toBe('Bearer bearer-token')
  })

  it('preserves a non-json error body for later request helpers after auth inspection', async () => {
    mockedGetAccessToken.mockReturnValue(null)
    mockedHasPersistedAuthSession.mockReturnValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON')
        },
        text: async () => 'Bad Gateway',
        clone: () => ({
          json: async () => {
            throw new SyntaxError('Unexpected token < in JSON')
          },
        }),
      }),
    )

    await expect(fetchCatalogSearch('suvs', 4)).rejects.toThrow('Bad Gateway')
  })

  it('uses the stored access token for bootstrap before attempting refresh', async () => {
    mockedGetAccessToken.mockReturnValue('stored-token')
    mockedHasPersistedAuthSession.mockReturnValue(true)
    mockedRefreshAccessToken.mockResolvedValue(true)
    const fetchMock = vi.fn().mockResolvedValue(
      mockJsonResponse({
        ok: true,
        body: {
          ok: true,
          auth: { kind: 'authenticated', user: { id: 'user-1', email: 'owner@example.com' } },
          conversation: {
            conversation_id: 'conversation-1',
            messages: [],
            ui_state: {
              current_page: '/us/en',
              current_component: 'VehicleGrid',
              active_filters: {},
              selected_vehicle: null,
              visible_components: [],
              scroll_position: 0,
              comparison_vehicle_ids: [],
              highlighted_vehicle_id: null,
              open_modal: null,
            },
            last_actions: [],
            resume_greeting: null,
          },
        },
      }),
    )
    vi.stubGlobal(
      'fetch',
      fetchMock,
    )

    const response = await fetchBootstrap()

    expect(mockedRefreshAccessToken).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(((fetchMock.mock.calls[0]?.[1] as RequestInit).headers as Headers).get('Authorization')).toBe('Bearer stored-token')
    expect(response.auth.kind).toBe('authenticated')
  })

  it('attempts auth refresh before bootstrap when a persisted auth session exists but no stored access token is available', async () => {
    mockedGetAccessToken.mockReturnValue(null)
    mockedHasPersistedAuthSession.mockReturnValue(true)
    mockedRefreshAccessToken.mockResolvedValue(true)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse({
          ok: true,
          body: {
            ok: true,
            auth: { kind: 'authenticated', user: { id: 'user-1', email: 'owner@example.com' } },
            conversation: {
              conversation_id: 'conversation-1',
              messages: [],
              ui_state: {
                current_page: '/us/en',
                current_component: 'VehicleGrid',
                active_filters: {},
                selected_vehicle: null,
                visible_components: [],
                scroll_position: 0,
                comparison_vehicle_ids: [],
                highlighted_vehicle_id: null,
                open_modal: null,
              },
              last_actions: [],
              resume_greeting: null,
            },
          },
        }),
      ),
    )

    const response = await fetchBootstrap()

    expect(mockedRefreshAccessToken).toHaveBeenCalledTimes(1)
    expect(response.auth.kind).toBe('authenticated')
  })

  it('does not attempt auth refresh before bootstrap when there is no persisted auth session', async () => {
    mockedGetAccessToken.mockReturnValue(null)
    mockedHasPersistedAuthSession.mockReturnValue(false)
    mockedRefreshAccessToken.mockResolvedValue(false)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse({
          ok: true,
          body: {
            ok: true,
            auth: { kind: 'guest', guest_session_id: 'guest-1' },
            conversation: {
              conversation_id: 'conversation-1',
              messages: [],
              ui_state: {
                current_page: '/us/en',
                current_component: 'VehicleGrid',
                active_filters: {},
                selected_vehicle: null,
                visible_components: [],
                scroll_position: 0,
                comparison_vehicle_ids: [],
                highlighted_vehicle_id: null,
                open_modal: null,
              },
              last_actions: [],
              resume_greeting: null,
            },
          },
        }),
      ),
    )

    const response = await fetchBootstrap()

    expect(mockedRefreshAccessToken).not.toHaveBeenCalled()
    expect(response.auth.kind).toBe('guest')
  })
})
