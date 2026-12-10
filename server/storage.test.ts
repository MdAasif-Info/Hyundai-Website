import { describe, expect, it } from 'vitest'
import { buildSearchVehiclesSqlQuery } from './storage.js'
import { filterLocalVehicles } from './agent/catalog.js'

describe('buildSearchVehiclesSqlQuery', () => {
  it('builds a query with all supported filters in parameter order', () => {
    const query = buildSearchVehiclesSqlQuery(
      {
        body_style: 'SUVs',
        fuel: 'Electric',
        price_max: 50000,
        feature_query: 'Blind-Spot View Monitor',
        ids: ['ioniq-5', 'kona-electric'],
      },
      12,
    )

    expect(query.text).toContain('where is_active and id = any($1::text[]) and lower(powertrain) like $2 and msrp <= $3 and id = any($4::text[]) and exists (')
    expect(query.text).toContain('limit $6')
    expect(query.values[0]).toEqual(expect.arrayContaining(['tucson-2026', 'santa-fe-2026', 'ioniq-5-2026']))
    expect(query.values[1]).toBe('%electric%')
    expect(query.values[2]).toBe(50000)
    expect(query.values[3]).toEqual(['ioniq-5', 'kona-electric'])
    expect(query.values[4]).toBe('%blind-spot%view%monitor%')
    expect(query.values[5]).toBe(12)
  })

  it('only returns active vehicles when no filters are provided', () => {
    const query = buildSearchVehiclesSqlQuery({}, 24)

    expect(query.text).toContain('where is_active')
    expect(query.text).toContain('order by msrp asc, model asc')
    expect(query.values).toEqual([24])
  })

  it('normalizes FCA-Ped feature filtering to the intended feature family', () => {
    const hits = filterLocalVehicles({
      feature_query: 'Forward Collision-Avoidance Assist with Pedestrian Detection (FCA-Ped)',
    }).map((vehicle) => vehicle.id)

    expect(hits).toEqual(
      expect.arrayContaining([
        'elantra-2026',
        'elantra-hybrid-2026',
        'kona-2026',
        'venue-2026',
        'santa-cruz-2026',
        'elantra-n-2026',
      ]),
    )
    expect(hits).toHaveLength(6)
  })
})
