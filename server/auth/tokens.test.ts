import { describe, expect, it } from 'vitest'
import { generateRefreshToken, hashRefreshToken, signAccessToken, verifyAccessToken } from './tokens.js'

describe('auth tokens', () => {
  it('signs and verifies access tokens', () => {
    const token = signAccessToken('user-123')

    expect(verifyAccessToken(token)).toEqual({ userId: 'user-123' })
  })

  it('generates and hashes refresh tokens deterministically', () => {
    const refreshToken = generateRefreshToken()

    expect(refreshToken).toMatch(/^[a-f0-9]{64}$/)
    expect(hashRefreshToken('fixed-token')).toBe(hashRefreshToken('fixed-token'))
    expect(hashRefreshToken('fixed-token')).not.toBe(hashRefreshToken('different-token'))
  })
})