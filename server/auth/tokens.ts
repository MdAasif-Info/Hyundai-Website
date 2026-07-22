import { createHash, randomBytes } from 'node:crypto'
import jwt, { type JwtPayload } from 'jsonwebtoken'
import { getConfig } from '../config.js'

type AccessTokenPayload = JwtPayload & {
  userId: string
}

const config = getConfig()
const { JsonWebTokenError, TokenExpiredError } = jwt

const readVerifiedPayload = (token: string) => jwt.verify(token, config.jwtAccessSecret) as AccessTokenPayload

export const signAccessToken = (userId: string): string =>
  jwt.sign({ userId }, config.jwtAccessSecret, { expiresIn: config.jwtAccessTtlSeconds })

export const verifyAccessToken = (token: string): { userId: string } | null => {
  try {
    const payload = readVerifiedPayload(token)
    return typeof payload.userId === 'string' ? { userId: payload.userId } : null
  } catch {
    return null
  }
}

export const readAccessTokenFailureCode = (token: string): 'AUTH_TOKEN_EXPIRED' | 'AUTH_TOKEN_INVALID' | null => {
  try {
    const payload = readVerifiedPayload(token)
    return typeof payload.userId === 'string' ? null : 'AUTH_TOKEN_INVALID'
  } catch (error) {
    if (error instanceof TokenExpiredError) {
      return 'AUTH_TOKEN_EXPIRED'
    }

    if (error instanceof JsonWebTokenError) {
      return 'AUTH_TOKEN_INVALID'
    }

    return 'AUTH_TOKEN_INVALID'
  }
}

export const generateRefreshToken = (): string => randomBytes(32).toString('hex')

export const hashRefreshToken = (token: string): string => createHash('sha256').update(token).digest('hex')