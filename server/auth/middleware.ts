import { randomUUID } from 'node:crypto'
import type { CookieOptions, NextFunction, Request, Response } from 'express'
import { getConfig } from '../config.js'
import { readAccessTokenFailureCode, verifyAccessToken } from './tokens.js'

declare global {
  namespace Express {
    interface Request {
      userId?: string
      guestSessionId?: string
    }
  }
}

const config = getConfig()

export const REFRESH_TOKEN_COOKIE_NAME = 'hyundai_refresh_token'
export const GUEST_SESSION_COOKIE_NAME = 'hyundai_guest_session'

const readBearerToken = (request: Request) => {
  const authorizationHeader = request.header('authorization')
  if (!authorizationHeader) {
    return null
  }

  const [scheme, token] = authorizationHeader.split(/\s+/, 2)
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null
  }

  return token.trim() || null
}

const buildBaseCookieOptions = (): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.authCookieSecure,
  path: '/',
})

export const buildRefreshCookieOptions = (): CookieOptions => ({
  ...buildBaseCookieOptions(),
  maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
})

export const buildGuestSessionCookieOptions = (): CookieOptions => ({
  ...buildBaseCookieOptions(),
  maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
})

const sendAuthError = (response: Response, errorCode: string, message: string) => {
  response.status(401).json({ ok: false, errorCode, message })
}

export const requireAuth = (request: Request, response: Response, next: NextFunction) => {
  const token = readBearerToken(request)
  if (!token) {
    sendAuthError(response, 'AUTH_TOKEN_MISSING', 'authentication required')
    return
  }

  const verified = verifyAccessToken(token)
  if (verified) {
    request.userId = verified.userId
    request.guestSessionId = undefined
    next()
    return
  }

  const failureCode = readAccessTokenFailureCode(token) ?? 'AUTH_TOKEN_INVALID'
  const message = failureCode === 'AUTH_TOKEN_EXPIRED' ? 'access token expired' : 'invalid access token'
  sendAuthError(response, failureCode, message)
}

export const resolveIdentity = (request: Request, response: Response, next: NextFunction) => {
  const token = readBearerToken(request)
  if (token) {
    const verified = verifyAccessToken(token)
    if (verified) {
      request.userId = verified.userId
      request.guestSessionId = undefined
      next()
      return
    }
  }

  const cookieValue = request.cookies?.[GUEST_SESSION_COOKIE_NAME]
  const guestSessionId = typeof cookieValue === 'string' && cookieValue.trim() ? cookieValue.trim() : randomUUID()

  if (guestSessionId !== cookieValue) {
    response.cookie(GUEST_SESSION_COOKIE_NAME, guestSessionId, buildGuestSessionCookieOptions())
  }

  request.userId = undefined
  request.guestSessionId = guestSessionId
  next()
}