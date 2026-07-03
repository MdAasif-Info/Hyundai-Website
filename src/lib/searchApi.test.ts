import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchCatalogSearch } from './searchApi'

describe('fetchCatalogSearch', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fills in collections when the API omits them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          summary: 'summary',
          hits: [
            {
              id: 'venue-2026',
              year: 2026,
              model: 'VENUE',
              category: 'SUVs',
              powertrain: 'Subcompact SUV',
              msrp: 20550,
              shownPrice: 22825,
              href: 'https://www.hyundaiusa.com/us/en/vehicles/venue',
              blurb: 'Entry-point SUV.',
              color: 'linear-gradient(135deg, #000000 0%, #111111 100%)',
              score: 0.42,
              searchDocument: 'venue suv',
            },
          ],
        }),
      }),
    )

    const response = await fetchCatalogSearch('suvs', 4)

    expect(response.hits[0]?.collections).toEqual(['SUVs'])
  })
})
