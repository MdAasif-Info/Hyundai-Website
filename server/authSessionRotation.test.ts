import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const state = {
    clientQueries: [] as string[],
    poolQueries: [] as string[],
  }

  return {
    state,
    reset() {
      state.clientQueries = []
      state.poolQueries = []
    },
  }
})

vi.mock('@neondatabase/serverless', () => {
  const currentSessionRow = {
    id: 'session-current',
    user_id: 'user-1',
    session_family_id: 'family-1',
    refresh_token_hash: 'current-hash',
    refresh_expires_at: '2030-01-01T00:00:00.000Z',
    replaced_at: null,
    replaced_by_session_id: null,
    revoked_at: null,
    revoke_reason: null,
    created_at: '2029-01-01T00:00:00.000Z',
    last_seen_at: '2029-01-01T00:00:00.000Z',
  }

  class Pool {
    on() {
      return this
    }

    async query(text: string) {
      mocks.state.poolQueries.push(text)
      return { rows: [] }
    }

    async connect() {
      return {
        query: async (text: string, values?: unknown[]) => {
          const normalized = text.replace(/\s+/g, ' ').trim()
          mocks.state.clientQueries.push(normalized)

          if (normalized === 'begin' || normalized === 'commit' || normalized === 'rollback') {
            return { rows: [] }
          }

          if (normalized.includes('from auth_sessions') && normalized.includes('for update')) {
            return { rows: [currentSessionRow] }
          }

          if (normalized.startsWith('insert into auth_sessions')) {
            return {
              rows: [
                {
                  id: values?.[0] ?? 'session-next',
                  user_id: 'user-1',
                  session_family_id: 'family-1',
                  refresh_token_hash: values?.[3] ?? 'next-hash',
                  refresh_expires_at:
                    values?.[4] instanceof Date
                      ? values[4].toISOString()
                      : '2030-01-02T00:00:00.000Z',
                  replaced_at: null,
                  replaced_by_session_id: null,
                  revoked_at: null,
                  revoke_reason: null,
                  created_at: '2029-01-02T00:00:00.000Z',
                  last_seen_at: '2029-01-02T00:00:00.000Z',
                },
              ],
            }
          }

          if (normalized.startsWith('update auth_sessions')) {
            return { rows: [] }
          }

          throw new Error(`Unexpected query: ${normalized}`)
        },
        release: () => undefined,
      }
    }
  }

  return {
    neonConfig: {},
    Pool,
  }
})

vi.mock('./config.js', () => ({
  getConfig: () => ({
    databaseUrl: 'postgres://test',
    plannerProvider: 'heuristic',
    plannerModel: 'gpt-5.4',
    authCookieSecure: false,
    refreshTokenTtlDays: 30,
  }),
}))

vi.mock('./embeddings.js', () => ({
  createEmbedding: vi.fn(),
  vectorLiteral: vi.fn(),
}))

describe('rotateAuthSession', () => {
  afterEach(() => {
    mocks.reset()
    vi.resetModules()
  })

  it('inserts the replacement auth session before updating replaced_by_session_id on the current row', async () => {
    const { rotateAuthSession } = await import('./storage.js')

    await rotateAuthSession('session-current', 'next-hash', new Date('2030-01-02T00:00:00.000Z'))

    const insertIndex = mocks.state.clientQueries.findIndex((query) => query.startsWith('insert into auth_sessions'))
    const updateIndex = mocks.state.clientQueries.findIndex((query) => query.startsWith('update auth_sessions'))

    expect(insertIndex).toBeGreaterThan(-1)
    expect(updateIndex).toBeGreaterThan(-1)
    expect(insertIndex).toBeLessThan(updateIndex)
  })
})