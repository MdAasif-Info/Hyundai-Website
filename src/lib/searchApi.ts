import type { Vehicle } from '../data/hyundaiData'
import type { AgentTurnRequest, AgentTurnResponse, SessionBootstrapResponse, SyncStateRequest, SyncStateResponse, UIAction, UIState } from '../../shared/agent'
import type { SessionEvent, SessionResumeData } from '../../shared/sessionEvents'
import type { GuideState } from '../../shared/guide'
import { getAccessToken, hasPersistedAuthSession, refreshAccessToken } from './authClient'

export type RemoteSearchHit = Vehicle & {
  score: number
  searchDocument: string
}

type RawRemoteSearchHit = Omit<RemoteSearchHit, 'collections'> & {
  collections?: Vehicle['collections']
}

export type RemoteSearchResponse = {
  ok: boolean
  summary: string
  hits: RemoteSearchHit[]
}

type RawRemoteSearchResponse = {
  ok: boolean
  summary: string
  hits: RawRemoteSearchHit[]
}

export type ApiHealth = {
  ok: boolean
  provider: string
  plannerProvider: string
  plannerModel: string
  dimensions: number
  documentCount: number
}

const parseJson = async <T>(response: Response) => {
  const payload = (await response.json()) as T
  return payload
}

type ApiErrorPayload = {
  ok?: boolean
  errorCode?: string
  message?: string
}

const retryableAuthErrorCodes = new Set([
  'AUTH_TOKEN_MISSING',
  'AUTH_TOKEN_INVALID',
  'AUTH_TOKEN_EXPIRED',
])

const buildHeaders = (headers?: HeadersInit) => {
  const resolvedHeaders = new Headers(headers)
  const accessToken = getAccessToken()

  if (accessToken) {
    resolvedHeaders.set('Authorization', `Bearer ${accessToken}`)
  }

  return resolvedHeaders
}

const readApiErrorPayload = async (response: Response) => {
  try {
    return await parseJson<ApiErrorPayload>(response.clone())
  } catch {
    return null
  }
}

const shouldRetryWithRefresh = (response: Response, errorCode: string | undefined) =>
  response.status === 401 && Boolean(errorCode && retryableAuthErrorCodes.has(errorCode))

const cloneRequestInit = (init: RequestInit = {}): RequestInit => ({
  ...init,
  headers: buildHeaders(init.headers),
})

export const authedFetch = async (input: string, init: RequestInit = {}) => {
  const firstResponse = await fetch(input, cloneRequestInit(init))

  if (firstResponse.ok) {
    return firstResponse
  }

  const firstErrorPayload = await readApiErrorPayload(firstResponse)
  if (!shouldRetryWithRefresh(firstResponse, firstErrorPayload?.errorCode)) {
    return firstResponse
  }

  const refreshed = await refreshAccessToken()
  if (!refreshed) {
    return firstResponse
  }

  return fetch(input, cloneRequestInit(init))
}

const normalizeRemoteSearchHit = (hit: RawRemoteSearchHit): RemoteSearchHit => ({
  ...hit,
  collections: hit.collections ?? [hit.category],
})

export const fetchApiHealth = async () => {
  const response = await authedFetch('/api/health')
  if (!response.ok) {
    throw new Error('Search API health check failed')
  }

  return parseJson<ApiHealth>(response)
}

export const fetchBootstrap = async () => {
  if (!getAccessToken() && hasPersistedAuthSession()) {
    await refreshAccessToken()
  }

  const response = await authedFetch('/api/chat/bootstrap')
  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || 'Bootstrap request failed')
  }

  return parseJson<SessionBootstrapResponse>(response)
}

export const fetchSyncState = async (payload: SyncStateRequest) => {
  const response = await authedFetch('/api/chat/sync-state', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || 'Sync state request failed')
  }

  return parseJson<SyncStateResponse>(response)
}

export const fetchCatalogSearch = async (query: string, limit = 4) => {
  const response = await authedFetch('/api/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, limit }),
  })

  if (!response.ok) {
    const payload = await response.text()
    throw new Error(payload || 'Search API request failed')
  }

  const payload = await parseJson<RawRemoteSearchResponse>(response)

  return {
    ...payload,
    hits: payload.hits.map((hit) => normalizeRemoteSearchHit(hit)),
  } satisfies RemoteSearchResponse
}

export const fetchAgentTurn = async (payload: AgentTurnRequest) => {
  const response = await authedFetch('/api/agent/turn', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || 'Agent turn request failed')
  }

  return parseJson<AgentTurnResponse>(response)
}

export const fetchGuideStep = async (payload: { state: GuideState; ui_state: UIState; last_actions: UIAction[] }) => {
  const response = await authedFetch('/api/agent/guide', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || 'Guide request failed')
  }

  return parseJson<AgentTurnResponse>(response)
}

export const fetchMergeGuestSession = async (
  events: SessionEvent[],
  guestSessionId?: string,
  snapshot?: { uiState: UIState | null; lastActions: UIAction[] },
): Promise<SessionResumeData> => {
  const response = await authedFetch('/api/session/merge-guest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      events,
      guest_session_id: guestSessionId ?? null,
      last_ui_state: snapshot?.uiState ?? null,
      last_actions: snapshot?.lastActions ?? [],
    }),
  })

  if (!response.ok) {
    throw new Error('Failed to merge guest session')
  }

  const json = await parseJson<{ ok: boolean; resume: SessionResumeData }>(response)
  return json.resume
}
