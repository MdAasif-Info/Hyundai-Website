import { describe, expect, it } from 'vitest'
import { buildSearchVehiclesSqlQuery } from './storage.js'

describe('buildSearchVehiclesSqlQuery', () => {
  it('builds a query with all supported filters in parameter order', () => {
    const query = buildSearchVehiclesSqlQuery(
      {
        body_style: 'SUVs',
        fuel: 'Electric',
        price_max: 50000,
        ids: ['ioniq-5', 'kona-electric'],
      },
      12,
    )

    expect(query.text).toContain('where id = any($1::text[]) and lower(powertrain) like $2 and msrp <= $3 and id = any($4::text[])')
    expect(query.text).toContain('limit $5')
    expect(query.values[0]).toEqual(expect.arrayContaining(['tucson-2026', 'santa-fe-2026', 'ioniq-5-2026']))
    expect(query.values[1]).toBe('%electric%')
    expect(query.values[2]).toBe(50000)
    expect(query.values[3]).toEqual(['ioniq-5', 'kona-electric'])
    expect(query.values[4]).toBe(12)
  })

  it('builds an unrestricted query when no filters are provided', () => {
    const query = buildSearchVehiclesSqlQuery({}, 24)

    expect(query.text).not.toContain('where')
    expect(query.text).toContain('order by msrp asc, model asc')
    expect(query.values).toEqual([24])
  })
})
