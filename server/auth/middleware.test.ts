import jwt from 'jsonwebtoken'
import express from 'express'
import { describe, expect, it } from 'vitest'
import { getConfig } from '../config.js'
import { requireAuth } from './middleware.js'
import { signAccessToken } from './tokens.js'

const config = getConfig()

const createProtectedApp = () => {
  const app = express()

  app.get('/protected', requireAuth, (request, response) => {
    response.json({ ok: true, userId: request.userId })
  })

  return app
}

const createServerHarness = async () => {
  const app = createProtectedApp()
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

describe('requireAuth', () => {
  it('returns AUTH_TOKEN_MISSING when the bearer token is absent', async () => {
    const harness = await createServerHarness()

    try {
      const response = await fetch(`${harness.baseUrl}/protected`)

      expect(response.status).toBe(401)
      await expect(response.json()).resolves.toMatchObject({
        ok: false,
        errorCode: 'AUTH_TOKEN_MISSING',
        message: 'authentication required',
      })
    } finally {
      await harness.close()
    }
  })

  it('returns AUTH_TOKEN_INVALID when the bearer token is invalid', async () => {
    const harness = await createServerHarness()

    try {
      const response = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Authorization: 'Bearer invalid-token' },
      })

      expect(response.status).toBe(401)
      await expect(response.json()).resolves.toMatchObject({
        ok: false,
        errorCode: 'AUTH_TOKEN_INVALID',
        message: 'invalid access token',
      })
    } finally {
      await harness.close()
    }
  })

  it('returns AUTH_TOKEN_EXPIRED when the bearer token is expired', async () => {
    const expiredToken = jwt.sign({ userId: 'user-123' }, config.jwtAccessSecret, { expiresIn: -1 })
    const harness = await createServerHarness()

    try {
      const response = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${expiredToken}` },
      })

      expect(response.status).toBe(401)
      await expect(response.json()).resolves.toMatchObject({
        ok: false,
        errorCode: 'AUTH_TOKEN_EXPIRED',
        message: 'access token expired',
      })
    } finally {
      await harness.close()
    }
  })

  it('allows a valid bearer token through', async () => {
    const token = signAccessToken('user-123')
    const harness = await createServerHarness()

    try {
      const response = await fetch(`${harness.baseUrl}/protected`, {
        headers: { Authorization: `Bearer ${token}` },
      })

      expect(response.status).toBe(200)
      await expect(response.json()).resolves.toEqual({ ok: true, userId: 'user-123' })
    } finally {
      await harness.close()
    }
  })
})