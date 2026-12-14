import { describe, expect, it } from 'vitest'
import { vehicles } from '../src/data/hyundaiData.ts'
import { toPublicVehicle } from './catalogStore.ts'

describe('toPublicVehicle', () => {
  it('keeps scraped-only fields such as hero media and drops unknown keys', () => {
    const scraped = {
      ...vehicles[0],
      heroVideoUrl: 'https://s7d1.scene7.com/is/content/hyundai/hero-0x1080-5000k',
      heroPosterUrl: 'https://s7d1.scene7.com/is/image/hyundai/hero',
      heroImageUrl: 'https://s7d1.scene7.com/is/image/hyundai/hero-photo',
      offers: [],
      internalNote: 'not for the browser',
    }

    const result = toPublicVehicle(scraped) as Record<string, unknown>

    expect(result.heroVideoUrl).toBe(scraped.heroVideoUrl)
    expect(result.heroPosterUrl).toBe(scraped.heroPosterUrl)
    expect(result.heroImageUrl).toBe(scraped.heroImageUrl)
    expect(result.offers).toEqual([])
    expect(result).not.toHaveProperty('internalNote')
  })
})
