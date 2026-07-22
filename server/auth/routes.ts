import { randomUUID } from 'node:crypto'
import { compare, hash } from 'bcryptjs'
import { Router, type NextFunction, type Request, type Response } from 'express'
import {
  createAuthSession,
  createUser,
  findUserByEmail,
  getAuthSessionByRefreshTokenHash,
  reparentGuestConversation,
  revokeAuthSessionByRefreshTokenHash,
  revokeAuthSessionFamily,
  rotateAuthSession,
} from '../storage.js'
import { getConfig } from '../config.js'
import {
  buildRefreshCookieOptions,
  GUEST_SESSION_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_NAME,
} from './middleware.js'
import { generateRefreshToken, hashRefreshToken, signAccessToken } from './tokens.js'

const config = getConfig()
const router = Router()

const asyncRoute = (handler: (request: Request, response: Response) => Promise<void>) =>
  (request: Request, response: Response, next: NextFunction) => {
    void Promise.resolve(handler(request, response)).catch(next)
  }

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const normalizeEmail = (value: string) => value.trim().toLowerCase()

const isStrongPassword = (value: string) =>
  value.length >= 12 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value)

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'

const buildRefreshExpiry = () => new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000)

const readGuestSessionId = (request: Request) => {
  const cookieValue = request.cookies?.[GUEST_SESSION_COOKIE_NAME]
  return typeof cookieValue === 'string' && cookieValue.trim() ? cookieValue.trim() : null
}

const clearGuestCookie = (response: Response) => {
  response.clearCookie(GUEST_SESSION_COOKIE_NAME, buildRefreshCookieOptions())
}

const clearRefreshCookie = (response: Response) => {
  response.clearCookie(REFRESH_TOKEN_COOKIE_NAME, buildRefreshCookieOptions())
}

const issueRefreshSession = async (response: Response, userId: string) => {
  const refreshToken = generateRefreshToken()
  await createAuthSession({
    userId,
    sessionFamilyId: randomUUID(),
    refreshTokenHash: hashRefreshToken(refreshToken),
    refreshExpiresAt: buildRefreshExpiry(),
  })
  response.cookie(REFRESH_TOKEN_COOKIE_NAME, refreshToken, buildRefreshCookieOptions())
}

const finishAuthenticatedResponse = async (request: Request, response: Response, userId: string) => {
  const guestSessionId = readGuestSessionId(request)
  if (guestSessionId) {
    await reparentGuestConversation(guestSessionId, userId)
    clearGuestCookie(response)
  }

  await issueRefreshSession(response, userId)
  response.status(200).json({ ok: true, accessToken: signAccessToken(userId) })
}

router.post('/signup', asyncRoute(async (request, response) => {
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : ''
  const email = typeof request.body?.email === 'string' ? normalizeEmail(request.body.email) : ''
  const password = typeof request.body?.password === 'string' ? request.body.password : ''

  if (!name) {
    response.status(400).json({ ok: false, errorCode: 'AUTH_INVALID_NAME', message: 'name is required' })
    return
  }

  if (!emailPattern.test(email)) {
    response.status(400).json({ ok: false, errorCode: 'AUTH_INVALID_EMAIL', message: 'valid email is required' })
    return
  }

  if (!isStrongPassword(password)) {
    response.status(400).json({
      ok: false,
      errorCode: 'AUTH_WEAK_PASSWORD',
      message: 'password must be at least 12 characters and include uppercase, lowercase, and a number',
    })
    return
  }

  try {
    const passwordHash = await hash(password, 12)
    const user = await createUser({ name, email, passwordHash })
    await finishAuthenticatedResponse(request, response, user.id)
  } catch (error) {
    if (isUniqueViolation(error)) {
      response.status(400).json({ ok: false, errorCode: 'AUTH_SIGNUP_FAILED', message: 'unable to create account' })
      return
    }

    throw error
  }
}))

router.post('/login', asyncRoute(async (request, response) => {
  const email = typeof request.body?.email === 'string' ? normalizeEmail(request.body.email) : ''
  const password = typeof request.body?.password === 'string' ? request.body.password : ''

  if (!email || !password) {
    response.status(400).json({ ok: false, errorCode: 'AUTH_INVALID_INPUT', message: 'email and password are required' })
    return
  }

  const user = await findUserByEmail(email)
  const passwordMatches = user ? await compare(password, user.passwordHash) : false

  if (!user || !passwordMatches) {
    response.status(401).json({ ok: false, errorCode: 'AUTH_INVALID_CREDENTIALS', message: 'invalid email or password' })
    return
  }

  await finishAuthenticatedResponse(request, response, user.id)
}))

router.post('/refresh', asyncRoute(async (request, response) => {
  const refreshToken = typeof request.cookies?.[REFRESH_TOKEN_COOKIE_NAME] === 'string'
    ? request.cookies[REFRESH_TOKEN_COOKIE_NAME]
    : ''

  if (!refreshToken) {
    response.status(401).json({ ok: false, errorCode: 'AUTH_REFRESH_MISSING', message: 'refresh token missing' })
    return
  }

  const session = await getAuthSessionByRefreshTokenHash(hashRefreshToken(refreshToken))
  if (!session) {
    clearRefreshCookie(response)
    response.status(401).json({ ok: false, errorCode: 'AUTH_REFRESH_INVALID', message: 'refresh token invalid' })
    return
  }

  if (session.revokedAt) {
    await revokeAuthSessionFamily(session.sessionFamilyId, 'refresh-token-reuse')
    clearRefreshCookie(response)
    response.status(401).json({ ok: false, errorCode: 'AUTH_REFRESH_REUSED', message: 'refresh token rejected' })
    return
  }

  if (Date.parse(session.refreshExpiresAt) <= Date.now()) {
    clearRefreshCookie(response)
    response.status(401).json({ ok: false, errorCode: 'AUTH_REFRESH_EXPIRED', message: 'refresh token expired' })
    return
  }

  const nextRefreshToken = generateRefreshToken()
  const rotatedSession = await rotateAuthSession(
    session.id,
    hashRefreshToken(nextRefreshToken),
    buildRefreshExpiry(),
  )

  if (!rotatedSession) {
    clearRefreshCookie(response)
    response.status(401).json({ ok: false, errorCode: 'AUTH_REFRESH_INVALID', message: 'refresh token invalid' })
    return
  }

  response.cookie(REFRESH_TOKEN_COOKIE_NAME, nextRefreshToken, buildRefreshCookieOptions())
  response.status(200).json({ ok: true, accessToken: signAccessToken(session.userId) })
}))

router.post('/logout', asyncRoute(async (request, response) => {
  const refreshToken = typeof request.cookies?.[REFRESH_TOKEN_COOKIE_NAME] === 'string'
    ? request.cookies[REFRESH_TOKEN_COOKIE_NAME]
    : ''

  if (refreshToken) {
    await revokeAuthSessionByRefreshTokenHash(hashRefreshToken(refreshToken), 'logout')
  }

  clearRefreshCookie(response)
  response.status(200).json({ ok: true })
}))

export const authRouter = router