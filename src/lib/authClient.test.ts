// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'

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
})

describe('authClient', () => {
  afterEach(() => {
    globalThis.window.localStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('stores the returned access token after signup', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse({
          ok: true,
          body: { ok: true, accessToken: 'signup-token' },
        }),
      ),
    )

    const authClient = await import('./authClient')
    const response = await authClient.signup('Test User', 'test@example.com', 'Password12345')

    expect(response).toEqual({ ok: true, accessToken: 'signup-token' })
    expect(authClient.getAccessToken()).toBe('signup-token')
    expect(globalThis.window.localStorage.getItem('hyundai_access_token')).toBe('signup-token')
    expect(authClient.hasPersistedAuthSession()).toBe(true)
  })

  it('stores the returned access token after login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse({
          ok: true,
          body: { ok: true, accessToken: 'login-token' },
        }),
      ),
    )

    const authClient = await import('./authClient')
    const response = await authClient.login('login@example.com', 'Password12345')

    expect(response).toEqual({ ok: true, accessToken: 'login-token' })
    expect(authClient.getAccessToken()).toBe('login-token')
    expect(globalThis.window.localStorage.getItem('hyundai_access_token')).toBe('login-token')
    expect(authClient.hasPersistedAuthSession()).toBe(true)
  })

  it('preserves backend auth error details for failed login', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        mockJsonResponse({
          ok: false,
          status: 401,
          body: {
            ok: false,
            errorCode: 'AUTH_INVALID_CREDENTIALS',
            message: 'invalid email or password',
          },
        }),
      ),
    )

    const authClient = await import('./authClient')

    await expect(authClient.login('login@example.com', 'wrong-password')).rejects.toMatchObject({
      name: 'AuthClientError',
      status: 401,
      errorCode: 'AUTH_INVALID_CREDENTIALS',
      message: 'invalid email or password',
    })
    expect(authClient.getAccessToken()).toBeNull()
  })

  it('updates the stored token on successful refresh', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(
          mockJsonResponse({
            ok: true,
            body: { ok: true, accessToken: 'login-token' },
          }),
        )
        .mockResolvedValueOnce(
          mockJsonResponse({
            ok: true,
            body: { ok: true, accessToken: 'refreshed-token' },
          }),
        ),
    )

    const authClient = await import('./authClient')
    await authClient.login('login@example.com', 'Password12345')

    await expect(authClient.refreshAccessToken()).resolves.toBe(true)
    expect(authClient.getAccessToken()).toBe('refreshed-token')
  })

  it('returns false and clears the stored token after refresh failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(
          mockJsonResponse({
            ok: true,
            body: { ok: true, accessToken: 'login-token' },
          }),
        )
        .mockResolvedValueOnce(
          mockJsonResponse({
            ok: false,
            status: 401,
            body: {
              ok: false,
              errorCode: 'AUTH_REFRESH_EXPIRED',
              message: 'refresh token expired',
            },
          }),
        ),
    )

    const authClient = await import('./authClient')
    await authClient.login('login@example.com', 'Password12345')
    expect(authClient.getAccessToken()).toBe('login-token')

    await expect(authClient.refreshAccessToken()).resolves.toBe(false)
    expect(authClient.getAccessToken()).toBeNull()
    expect(authClient.hasPersistedAuthSession()).toBe(false)
  })

  it('clears the stored token on logout and calls the logout route', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse({
          ok: true,
          body: { ok: true, accessToken: 'login-token' },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          ok: true,
          body: { ok: true },
        }),
      )

    vi.stubGlobal('fetch', fetchMock)

    const authClient = await import('./authClient')
    await authClient.login('login@example.com', 'Password12345')
    expect(authClient.getAccessToken()).toBe('login-token')

    await expect(authClient.logout()).resolves.toEqual({ ok: true })
    expect(authClient.getAccessToken()).toBeNull()
    expect(authClient.hasPersistedAuthSession()).toBe(false)
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/auth/logout',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
      }),
    )
  })

  it('restores the access token from localStorage on a fresh module load', async () => {
    globalThis.window.localStorage.setItem('hyundai_access_token', 'persisted-token')
    globalThis.window.localStorage.setItem('hyundai_auth_session', 'authenticated')

    const authClient = await import('./authClient')

    expect(authClient.getAccessToken()).toBe('persisted-token')
    expect(authClient.hasPersistedAuthSession()).toBe(true)
  })
})