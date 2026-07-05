import type { Vehicle } from '../data/hyundaiData'
import type { AgentTurnRequest, AgentTurnResponse } from '../../shared/agent'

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

const normalizeRemoteSearchHit = (hit: RawRemoteSearchHit): RemoteSearchHit => ({
  ...hit,
  collections: hit.collections ?? [hit.category],
})

export const fetchApiHealth = async () => {
  const response = await fetch('/api/health')
  if (!response.ok) {
    throw new Error('Search API health check failed')
  }

  return parseJson<ApiHealth>(response)
}

export const fetchCatalogSearch = async (query: string, limit = 4) => {
  const response = await fetch('/api/search', {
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
  const response = await fetch('/api/agent/turn', {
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
