import type { AuthCredentials, AuthSuccessResponse, RefreshAccessTokenResponse } from '../../shared/agent'

type AuthErrorPayload = {
  ok: false
  errorCode?: string
  message?: string
}

const ACCESS_TOKEN_STORAGE_KEY = 'hyundai_access_token'
const AUTH_SESSION_STORAGE_KEY = 'hyundai_auth_session'

const readStorage = (key: string) => {
  try {
    return globalThis.window?.localStorage.getItem(key) ?? null
  } catch {
    return null
  }
}

const writeStorage = (key: string, value: string) => {
  try {
    globalThis.window?.localStorage.setItem(key, value)
  } catch {
    // ignore
  }
}

const removeStorage = (key: string) => {
  try {
    globalThis.window?.localStorage.removeItem(key)
  } catch {
    // ignore
  }
}

let currentAccessToken: string | null = readStorage(ACCESS_TOKEN_STORAGE_KEY)

const parseJson = async <T>(response: Response) => {
  const payload = (await response.json()) as T
  return payload
}

const clearAccessToken = () => {
  currentAccessToken = null
  removeStorage(ACCESS_TOKEN_STORAGE_KEY)
}

const setAccessToken = (accessToken: string) => {
  currentAccessToken = accessToken
  writeStorage(ACCESS_TOKEN_STORAGE_KEY, accessToken)
}

const persistAuthSession = () => {
  writeStorage(AUTH_SESSION_STORAGE_KEY, 'authenticated')
}

const clearPersistedAuthSession = () => {
  clearAccessToken()
  removeStorage(AUTH_SESSION_STORAGE_KEY)
}

export class AuthClientError extends Error {
  readonly errorCode: string | null
  readonly status: number

  constructor(message: string, status: number, errorCode: string | null = null) {
    super(message)
    this.name = 'AuthClientError'
    this.errorCode = errorCode
    this.status = status
  }
}

const buildJsonHeaders = () => ({
  'Content-Type': 'application/json',
})

const readErrorPayload = async (response: Response) => {
  try {
    return await parseJson<AuthErrorPayload>(response)
  } catch {
    return null
  }
}

const requestAuthJson = async <T>(input: string, init: RequestInit = {}) => {
  const response = await fetch(input, {
    credentials: 'same-origin',
    ...init,
  })

  if (!response.ok) {
    const errorPayload = await readErrorPayload(response)
    throw new AuthClientError(
      errorPayload?.message ?? `Auth request failed with status ${response.status}`,
      response.status,
      errorPayload?.errorCode ?? null,
    )
  }

  return parseJson<T>(response)
}

export const getAccessToken = () => currentAccessToken

export const hasPersistedAuthSession = () => readStorage(AUTH_SESSION_STORAGE_KEY) === 'authenticated'

export const signup = async (name: string, email: string, password: string) => {
  const payload = await requestAuthJson<AuthSuccessResponse>('/api/auth/signup', {
    method: 'POST',
    headers: buildJsonHeaders(),
    body: JSON.stringify({ name, email, password }),
  })

  persistAuthSession()
  setAccessToken(payload.accessToken)
  return payload
}

export const login = async (email: string, password: string) => {
  const credentials: AuthCredentials = { email, password }
  const payload = await requestAuthJson<AuthSuccessResponse>('/api/auth/login', {
    method: 'POST',
    headers: buildJsonHeaders(),
    body: JSON.stringify(credentials),
  })

  persistAuthSession()
  setAccessToken(payload.accessToken)
  return payload
}

export const refreshAccessToken = async () => {
  try {
    const payload = await requestAuthJson<RefreshAccessTokenResponse>('/api/auth/refresh', {
      method: 'POST',
    })

    persistAuthSession()
    setAccessToken(payload.accessToken)
    return true
  } catch {
    clearPersistedAuthSession()
    return false
  }
}

export const logout = async () => {
  clearPersistedAuthSession()
  return requestAuthJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  })
}