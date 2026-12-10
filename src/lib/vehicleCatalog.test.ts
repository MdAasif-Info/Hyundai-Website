import { afterEach, describe, expect, it, vi } from 'vitest'
import { vehicles as bundledVehicles } from '../data/hyundaiData'
import { getVehicles, loadVehicleCatalog, resetVehicleCatalog } from './vehicleCatalog'

const jsonResponse = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response

describe('vehicleCatalog', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetVehicleCatalog()
  })

  it('replaces the bundled data with valid vehicles from the API', async () => {
    const remote = { ...bundledVehicles[0], msrp: 1, model: 'Scraped model' }
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ vehicles: [remote, { id: 'broken' }] })))

    await loadVehicleCatalog()

    expect(getVehicles()).toEqual([remote])
  })

  it.each([
    ['the request fails', async () => Promise.reject(new Error('offline'))],
    ['the API returns an error status', async () => jsonResponse({}, false)],
    ['the API returns no usable vehicles', async () => jsonResponse({ vehicles: [{ id: 'broken' }] })],
  ])('keeps the bundled data when %s', async (_label, fetchImpl) => {
    vi.stubGlobal('fetch', vi.fn(fetchImpl))

    await loadVehicleCatalog()

    expect(getVehicles()).toBe(bundledVehicles)
  })
})
