import { afterEach, describe, expect, it, vi } from 'vitest'
import { vehicles as staticVehicles, type Vehicle } from '../src/data/hyundaiData.ts'

const mocks = vi.hoisted(() => ({ loadActiveCatalog: vi.fn() }))

vi.mock('./storage.js', async () => {
  const actual = await vi.importActual<typeof import('./storage.js')>('./storage.js')
  return { ...actual, loadActiveCatalog: mocks.loadActiveCatalog }
})

const fetchCatalog = async () => {
  const { createApp } = await import('./index.js')
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const listening = createApp().listen(0, () => resolve(listening))
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no address')
    const response = await fetch(`http://127.0.0.1:${address.port}/api/catalog/vehicles`)
    return { response, text: await response.text() }
  } finally {
    server.close()
  }
}

describe('GET /api/catalog/vehicles', () => {
  afterEach(async () => {
    const { resetCatalogToStatic } = await import('./catalogStore.js')
    resetCatalogToStatic()
    vi.clearAllMocks()
  })

  it('serves the database catalog with only public vehicle fields', async () => {
    const scraped = {
      ...staticVehicles[0],
      msrp: 12345,
      offers: [],
      internalNote: 'should not leak',
      databaseUrl: process.env.DATABASE_URL ?? 'postgres://secret',
    } as Vehicle
    mocks.loadActiveCatalog.mockResolvedValue([scraped])

    const { response, text } = await fetchCatalog()
    const body = JSON.parse(text) as { source: string; vehicles: Array<Record<string, unknown>> }

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('max-age=300')
    expect(body.source).toBe('database')
    expect(body.vehicles).toHaveLength(1)
    expect(body.vehicles[0]).toMatchObject({ id: staticVehicles[0].id, msrp: 12345 })
    expect(body.vehicles[0]).not.toHaveProperty('internalNote')
    expect(body.vehicles[0]).not.toHaveProperty('databaseUrl')
    expect(text).not.toMatch(/postgres(ql)?:\/\//)
  })

  it('falls back to the bundled catalog when the database fails or is empty', async () => {
    mocks.loadActiveCatalog.mockRejectedValueOnce(new Error('connection refused'))
    const failedResponse = await fetchCatalog()
    const failed = JSON.parse(failedResponse.text) as { source: string; vehicles: unknown[] }
    expect(failed.source).toBe('static')
    expect(failed.vehicles).toHaveLength(staticVehicles.length)
    expect(failedResponse.response.headers.get('cache-control')).toBe('no-store')

    const { resetCatalogToStatic } = await import('./catalogStore.js')
    resetCatalogToStatic()
    mocks.loadActiveCatalog.mockResolvedValueOnce([])
    const empty = JSON.parse((await fetchCatalog()).text) as { source: string; vehicles: unknown[] }
    expect(empty.source).toBe('static')
    expect(empty.vehicles).toHaveLength(staticVehicles.length)
  })

  it('makes scraped vehicles valid targets for agent actions', async () => {
    const { replaceCatalog } = await import('./catalogStore.js')
    const { validRoutes, vehicleIds } = await import('./agent/catalog.js')
    replaceCatalog([{ ...staticVehicles[0], id: 'kona-electric-2025' }], 'database')

    expect(vehicleIds.has('kona-electric-2025')).toBe(true)
    expect(validRoutes.has('/vehicles/kona-electric-2025')).toBe(true)
    expect(vehicleIds.has(staticVehicles[0].id)).toBe(false)
  })
})
