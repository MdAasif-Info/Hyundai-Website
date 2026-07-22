import { hash } from 'bcryptjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GUEST_SESSION_COOKIE_NAME, REFRESH_TOKEN_COOKIE_NAME } from './auth/middleware.js'

const mocks = vi.hoisted(() => {
  type UserRecord = {
    id: string
    name: string
    email: string
    passwordHash: string
    createdAt: string
    updatedAt: string
    lastActiveAt: string
  }

  type AuthSessionRecord = {
    id: string
    userId: string
    sessionFamilyId: string
    refreshTokenHash: string
    refreshExpiresAt: string
    replacedAt: string | null
    replacedBySessionId: string | null
    revokedAt: string | null
    revokeReason: string | null
    createdAt: string
    lastSeenAt: string
  }

  const state = {
    nextUserId: 1,
    nextSessionId: 1,
    refreshTokenCounter: 0,
    usersByEmail: new Map<string, UserRecord>(),
    usersById: new Map<string, UserRecord>(),
    sessionsById: new Map<string, AuthSessionRecord>(),
    sessionsByHash: new Map<string, AuthSessionRecord>(),
    reparentCalls: [] as Array<{ guestSessionId: string; userId: string }>,
  }

  return {
    state,
    reset() {
      state.nextUserId = 1
      state.nextSessionId = 1
      state.refreshTokenCounter = 0
      state.usersByEmail.clear()
      state.usersById.clear()
      state.sessionsById.clear()
      state.sessionsByHash.clear()
      state.reparentCalls = []
    },
  }
})

vi.mock('./auth/tokens.js', async () => {
  const actual = await vi.importActual<typeof import('./auth/tokens.js')>('./auth/tokens.js')

  return {
    ...actual,
    generateRefreshToken: vi.fn(() => `refresh-token-${++mocks.state.refreshTokenCounter}`),
  }
})

vi.mock('./storage.js', async () => {
  const actual = await vi.importActual<typeof import('./storage.js')>('./storage.js')

  const nowIso = () => new Date().toISOString()

  return {
    ...actual,
    getHealth: vi.fn(async () => ({ ok: true, provider: 'mock', plannerProvider: 'heuristic', plannerModel: 'gpt-5.4', dimensions: 256, documentCount: 0 })),
    ingestVehicleCatalog: vi.fn(),
    searchVehicles: vi.fn(),
    searchVehiclesSql: vi.fn(),
    getOrCreateConversation: vi.fn(),
    getConversationMessages: vi.fn(async () => []),
    getConversationState: vi.fn(async () => null),
    getLatestInteractionEvent: vi.fn(async () => null),
    appendMessage: vi.fn(),
    recordInteractionEvent: vi.fn(),
    upsertConversationState: vi.fn(),
    findUserById: vi.fn(async (id: string) => mocks.state.usersById.get(id) ?? null),
    createUser: vi.fn(async ({ name, email, passwordHash }: { name: string; email: string; passwordHash: string }) => {
      const normalizedEmail = email.trim().toLowerCase()
      if (mocks.state.usersByEmail.has(normalizedEmail)) {
        throw { code: '23505' }
      }

      const user = {
        id: `user-${mocks.state.nextUserId++}`,
        name,
        email: normalizedEmail,
        passwordHash,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        lastActiveAt: nowIso(),
      }
      mocks.state.usersByEmail.set(normalizedEmail, user)
      mocks.state.usersById.set(user.id, user)
      return user
    }),
    findUserByEmail: vi.fn(async (email: string) => mocks.state.usersByEmail.get(email.trim().toLowerCase()) ?? null),
    createAuthSession: vi.fn(async ({ userId, sessionFamilyId, refreshTokenHash, refreshExpiresAt }: {
      userId: string
      sessionFamilyId: string
      refreshTokenHash: string
      refreshExpiresAt: Date
    }) => {
      const session = {
        id: `session-${mocks.state.nextSessionId++}`,
        userId,
        sessionFamilyId,
        refreshTokenHash,
        refreshExpiresAt: refreshExpiresAt.toISOString(),
        replacedAt: null,
        replacedBySessionId: null,
        revokedAt: null,
        revokeReason: null,
        createdAt: nowIso(),
        lastSeenAt: nowIso(),
      }
      mocks.state.sessionsById.set(session.id, session)
      mocks.state.sessionsByHash.set(session.refreshTokenHash, session)
      return session
    }),
    getAuthSessionByRefreshTokenHash: vi.fn(async (refreshTokenHash: string) => mocks.state.sessionsByHash.get(refreshTokenHash) ?? null),
    revokeAuthSessionFamily: vi.fn(async (sessionFamilyId: string, revokeReason: string) => {
      for (const session of mocks.state.sessionsById.values()) {
        if (session.sessionFamilyId === sessionFamilyId && !session.revokedAt) {
          session.revokedAt = nowIso()
          session.revokeReason = revokeReason
        }
      }
    }),
    revokeAuthSessionByRefreshTokenHash: vi.fn(async (refreshTokenHash: string, revokeReason: string) => {
      const session = mocks.state.sessionsByHash.get(refreshTokenHash)
      if (!session || session.revokedAt) {
        return false
      }

      session.revokedAt = nowIso()
      session.revokeReason = revokeReason
      session.lastSeenAt = nowIso()
      return true
    }),
    rotateAuthSession: vi.fn(async (sessionId: string, newRefreshTokenHash: string, newRefreshExpiresAt: Date) => {
      const currentSession = mocks.state.sessionsById.get(sessionId)
      if (!currentSession) {
        return null
      }

      const nextSessionId = `session-${mocks.state.nextSessionId++}`
      currentSession.revokedAt = nowIso()
      currentSession.revokeReason = currentSession.revokeReason ?? 'rotated'
      currentSession.replacedAt = nowIso()
      currentSession.replacedBySessionId = nextSessionId
      currentSession.lastSeenAt = nowIso()

      const nextSession = {
        id: nextSessionId,
        userId: currentSession.userId,
        sessionFamilyId: currentSession.sessionFamilyId,
        refreshTokenHash: newRefreshTokenHash,
        refreshExpiresAt: newRefreshExpiresAt.toISOString(),
        replacedAt: null,
        replacedBySessionId: null,
        revokedAt: null,
        revokeReason: null,
        createdAt: nowIso(),
        lastSeenAt: nowIso(),
      }

      mocks.state.sessionsById.set(nextSession.id, nextSession)
      mocks.state.sessionsByHash.set(nextSession.refreshTokenHash, nextSession)
      return nextSession
    }),
    reparentGuestConversation: vi.fn(async (guestSessionId: string, userId: string) => {
      mocks.state.reparentCalls.push({ guestSessionId, userId })
      return {
        id: `conversation-${guestSessionId}`,
        identityType: 'user',
        userId,
        guestSessionId: null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        lastActiveAt: nowIso(),
      }
    }),
  }
})

vi.mock('./agent/service.js', () => ({
  executeAgentTurn: vi.fn(),
}))

import { hashRefreshToken, verifyAccessToken } from './auth/tokens.js'

const readSetCookies = (response: Response) => {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] }
  return headers.getSetCookie?.() ?? (() => {
    const value = response.headers.get('set-cookie')
    return value ? [value] : []
  })()
}

const readCookie = (response: Response, name: string) => {
  const cookieHeader = readSetCookies(response).find((header) => header.startsWith(`${name}=`))
  return cookieHeader ? cookieHeader.split(';', 1)[0] : null
}

const createServerHarness = async () => {
  const { createApp } = await import('./index.js')
  const app = createApp()
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const listeningServer = app.listen(0, () => resolve(listeningServer))
  })

  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('test server address unavailable')
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    async close() {
      server.closeAllConnections?.()
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
    },
  }
}

const seedUser = async ({
  id = `user-${mocks.state.nextUserId++}`,
  name = 'Existing User',
  email = 'existing@example.com',
  password = 'Password12345',
}: {
  id?: string
  name?: string
  email?: string
  password?: string
}) => {
  const user = {
    id,
    name,
    email: email.toLowerCase(),
    passwordHash: await hash(password, 12),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  }

  mocks.state.usersByEmail.set(user.email, user)
  mocks.state.usersById.set(user.id, user)
  return user
}

describe('/api/auth routes', () => {
  beforeEach(() => {
    mocks.reset()
  })

  afterEach(() => {
    vi.resetModules()
  })

  it('signup reparents a guest conversation using the guest cookie and clears that cookie', async () => {
    const harness = await createServerHarness()

    try {
      const guestCookie = `${GUEST_SESSION_COOKIE_NAME}=guest-123`
      const response = await fetch(`${harness.baseUrl}/api/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: guestCookie,
        },
        body: JSON.stringify({
          name: 'New User',
          email: 'new@example.com',
          password: 'Password12345',
        }),
      })

      expect(response.ok).toBe(true)
      const payload = await response.json() as { ok: boolean; accessToken: string }
      expect(payload.ok).toBe(true)
      expect(verifyAccessToken(payload.accessToken)).toEqual({ userId: 'user-1' })
      expect(mocks.state.reparentCalls).toEqual([{ guestSessionId: 'guest-123', userId: 'user-1' }])
      expect(readSetCookies(response).some((cookie) => cookie.startsWith(`${GUEST_SESSION_COOKIE_NAME}=`))).toBe(true)
      expect(readCookie(response, REFRESH_TOKEN_COOKIE_NAME)).toBe('hyundai_refresh_token=refresh-token-1')
    } finally {
      await harness.close()
    }
  }, 15000)

  it('login issues valid access and refresh tokens', async () => {
    const harness = await createServerHarness()
    await seedUser({ email: 'login@example.com', password: 'Password12345' })

    try {
      const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'login@example.com', password: 'Password12345' }),
      })

      expect(response.ok).toBe(true)
      const payload = await response.json() as { ok: boolean; accessToken: string }
      expect(payload.ok).toBe(true)
      expect(verifyAccessToken(payload.accessToken)).toEqual({ userId: 'user-1' })
      expect(readCookie(response, REFRESH_TOKEN_COOKIE_NAME)).toBe('hyundai_refresh_token=refresh-token-1')
      expect(mocks.state.sessionsById.size).toBe(1)
    } finally {
      await harness.close()
    }
  }, 15000)

  it('refresh rotates the refresh token and preserves the session family id', async () => {
    const harness = await createServerHarness()
    await seedUser({ email: 'rotate@example.com', password: 'Password12345' })

    try {
      const loginResponse = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rotate@example.com', password: 'Password12345' }),
      })
      const initialRefreshCookie = readCookie(loginResponse, REFRESH_TOKEN_COOKIE_NAME)
      if (!initialRefreshCookie) {
        throw new Error('refresh cookie missing from login response')
      }

      const initialSession = mocks.state.sessionsByHash.get(hashRefreshToken('refresh-token-1'))
      if (!initialSession) {
        throw new Error('initial session missing')
      }

      const refreshResponse = await fetch(`${harness.baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: initialRefreshCookie },
      })

      expect(refreshResponse.ok).toBe(true)
      const payload = await refreshResponse.json() as { ok: boolean; accessToken: string }
      expect(payload.ok).toBe(true)
      expect(verifyAccessToken(payload.accessToken)).toEqual({ userId: 'user-1' })

      const rotatedRefreshCookie = readCookie(refreshResponse, REFRESH_TOKEN_COOKIE_NAME)
      expect(rotatedRefreshCookie).toBe('hyundai_refresh_token=refresh-token-2')

      const rotatedSession = mocks.state.sessionsByHash.get(hashRefreshToken('refresh-token-2'))
      expect(rotatedSession?.sessionFamilyId).toBe(initialSession.sessionFamilyId)
      expect(initialSession.replacedBySessionId).toBe(rotatedSession?.id ?? null)
      expect(initialSession.revokedAt).not.toBeNull()
    } finally {
      await harness.close()
    }
  }, 15000)

  it('reusing an already revoked refresh token revokes the whole session family', async () => {
    const harness = await createServerHarness()
    await seedUser({ email: 'reuse@example.com', password: 'Password12345' })

    try {
      const loginResponse = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'reuse@example.com', password: 'Password12345' }),
      })
      const firstRefreshCookie = readCookie(loginResponse, REFRESH_TOKEN_COOKIE_NAME)
      if (!firstRefreshCookie) {
        throw new Error('refresh cookie missing from login response')
      }

      const rotateResponse = await fetch(`${harness.baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: firstRefreshCookie },
      })
      expect(rotateResponse.ok).toBe(true)

      const currentSession = mocks.state.sessionsByHash.get(hashRefreshToken('refresh-token-2'))
      expect(currentSession?.revokedAt).toBeNull()

      const replayResponse = await fetch(`${harness.baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: firstRefreshCookie },
      })

      expect(replayResponse.status).toBe(401)
      const payload = await replayResponse.json() as { ok: boolean; errorCode: string }
      expect(payload.ok).toBe(false)
      expect(payload.errorCode).toBe('AUTH_REFRESH_REUSED')
      expect(currentSession?.revokedAt).not.toBeNull()
      expect(currentSession?.revokeReason).toBe('refresh-token-reuse')
    } finally {
      await harness.close()
    }
  }, 15000)

  it('logout revokes only the presented session, not the whole family', async () => {
    const harness = await createServerHarness()
    await seedUser({ email: 'logout@example.com', password: 'Password12345' })

    try {
      const loginResponse = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'logout@example.com', password: 'Password12345' }),
      })
      const refreshCookie = readCookie(loginResponse, REFRESH_TOKEN_COOKIE_NAME)
      if (!refreshCookie) {
        throw new Error('refresh cookie missing from login response')
      }

      const targetSession = mocks.state.sessionsByHash.get(hashRefreshToken('refresh-token-1'))
      if (!targetSession) {
        throw new Error('target session missing')
      }

      const siblingSession = {
        id: 'session-sibling',
        userId: targetSession.userId,
        sessionFamilyId: targetSession.sessionFamilyId,
        refreshTokenHash: hashRefreshToken('sibling-refresh-token'),
        refreshExpiresAt: new Date(Date.now() + 60_000).toISOString(),
        replacedAt: null,
        replacedBySessionId: null,
        revokedAt: null,
        revokeReason: null,
        createdAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      }
      mocks.state.sessionsById.set(siblingSession.id, siblingSession)
      mocks.state.sessionsByHash.set(siblingSession.refreshTokenHash, siblingSession)

      const logoutResponse = await fetch(`${harness.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: refreshCookie },
      })

      expect(logoutResponse.ok).toBe(true)
      expect(targetSession.revokedAt).not.toBeNull()
      expect(targetSession.revokeReason).toBe('logout')
      expect(siblingSession.revokedAt).toBeNull()
    } finally {
      await harness.close()
    }
  }, 15000)

  it('revoked and expired refresh tokens cannot mint a new access token', async () => {
    const harness = await createServerHarness()
    await seedUser({ email: 'invalid@example.com', password: 'Password12345' })

    try {
      const loginResponse = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'invalid@example.com', password: 'Password12345' }),
      })
      const refreshCookie = readCookie(loginResponse, REFRESH_TOKEN_COOKIE_NAME)
      if (!refreshCookie) {
        throw new Error('refresh cookie missing from login response')
      }

      const logoutResponse = await fetch(`${harness.baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: refreshCookie },
      })
      expect(logoutResponse.ok).toBe(true)

      const revokedReplayResponse = await fetch(`${harness.baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: refreshCookie },
      })
      expect(revokedReplayResponse.status).toBe(401)
      const revokedPayload = await revokedReplayResponse.json() as { ok: boolean; errorCode: string; accessToken?: string }
      expect(revokedPayload.ok).toBe(false)
      expect(revokedPayload.errorCode).toBe('AUTH_REFRESH_REUSED')
      expect(revokedPayload).not.toHaveProperty('accessToken')

      const secondLoginResponse = await fetch(`${harness.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'invalid@example.com', password: 'Password12345' }),
      })
      const secondRefreshCookie = readCookie(secondLoginResponse, REFRESH_TOKEN_COOKIE_NAME)
      if (!secondRefreshCookie) {
        throw new Error('refresh cookie missing from second login response')
      }

      const expiringSession = mocks.state.sessionsByHash.get(hashRefreshToken('refresh-token-2'))
      if (!expiringSession) {
        throw new Error('expiring session missing')
      }
      expiringSession.refreshExpiresAt = new Date(Date.now() - 60_000).toISOString()

      const expiredResponse = await fetch(`${harness.baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Cookie: secondRefreshCookie },
      })
      expect(expiredResponse.status).toBe(401)
      const expiredPayload = await expiredResponse.json() as { ok: boolean; errorCode: string; accessToken?: string }
      expect(expiredPayload.ok).toBe(false)
      expect(expiredPayload.errorCode).toBe('AUTH_REFRESH_EXPIRED')
      expect(expiredPayload).not.toHaveProperty('accessToken')
    } finally {
      await harness.close()
    }
  }, 15000)
})