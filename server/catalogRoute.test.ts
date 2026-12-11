import { afterEach, describe, expect, it, vi } from 'vitest'
import { vehicles as staticVehicles, type Vehicle } from '../src/data/hyundaiData.ts'

const mocks = vi.hoisted(() => ({ loadActiveCatalog: vi.fn(), loadHeroSlides: vi.fn() }))

vi.mock('./storage.js', async () => {
  const actual = await vi.importActual<typeof import('./storage.js')>('./storage.js')
  return { ...actual, loadActiveCatalog: mocks.loadActiveCatalog, loadHeroSlides: mocks.loadHeroSlides }
})

const fetchPath = async (path: string) => {
  const { createApp } = await import('./index.js')
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const listening = createApp().listen(0, () => resolve(listening))
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no address')
    const response = await fetch(`http://127.0.0.1:${address.port}${path}`)
    return { response, text: await response.text() }
  } finally {
    server.close()
  }
}

const fetchCatalog = () => fetchPath('/api/catalog/vehicles')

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

describe('GET /api/home/hero', () => {
  afterEach(async () => {
    const { resetHeroSlideCache } = await import('./heroSlides.js')
    const { resetCatalogToStatic } = await import('./catalogStore.js')
    resetHeroSlideCache()
    resetCatalogToStatic()
    vi.clearAllMocks()
  })

  const slide = {
    id: 'tucson',
    variant: 'standard',
    eyebrow: '2026',
    headline: 'TUCSON',
    subhead: null,
    body: null,
    offers: [],
    ctaLabel: 'Learn more',
    ctaHref: 'https://www.hyundaiusa.com/us/en/vehicles/tucson',
    desktopImageUrl: 'https://img.example/tucson.webp',
    mobileImageUrl: null,
    legal: null,
  }

  it('serves slides and turns links to known vehicles into in-app routes', async () => {
    mocks.loadActiveCatalog.mockResolvedValue(staticVehicles)
    mocks.loadHeroSlides.mockResolvedValue([slide, { ...slide, id: 'offers', ctaHref: 'https://www.hyundaiusa.com/us/en/offers' }])

    const body = JSON.parse((await fetchPath('/api/home/hero')).text) as { source: string; slides: Array<{ ctaHref: string }> }

    expect(body.source).toBe('database')
    expect(body.slides.map((s) => s.ctaHref)).toEqual(['/vehicles/tucson-2026', 'https://www.hyundaiusa.com/us/en/offers'])
  })

  it('returns no slides (client keeps its built-in hero) when the database fails', async () => {
    mocks.loadActiveCatalog.mockResolvedValue(staticVehicles)
    mocks.loadHeroSlides.mockRejectedValue(new Error('connection refused'))

    const { response, text } = await fetchPath('/api/home/hero')

    expect(response.status).toBe(200)
    expect(JSON.parse(text)).toEqual({ source: 'none', slides: [] })
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})
