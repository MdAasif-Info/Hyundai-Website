import { describe, expect, it } from 'vitest'
import { vehicles as bundledVehicles, type Vehicle, type VehicleOffer } from '../data/hyundaiData'
import type { HeroSlide } from '../../shared/hero'
import { describeOffer, headlineOffer, offerBadgeLabel } from '../../shared/offers'
import { buildOfferSlide, withOfferSlide } from './heroSlides'

const offer = (overrides: Partial<VehicleOffer>): VehicleOffer => ({
  offerType: 'cash',
  title: 'Offer',
  variant: null,
  modelYear: 2026,
  region: 'CA',
  amount: null,
  apr: null,
  termMonths: null,
  monthlyPayment: null,
  dueAtSigning: null,
  validFrom: '2026-12-01',
  validTo: '2027-01-04',
  sourceUrl: 'https://www.hyundaiusa.com/us/en/offers',
  ...overrides,
})

const withOffers = (id: string, offers: VehicleOffer[]): Vehicle => ({ ...bundledVehicles.find((v) => v.id === id)!, offers })

const scrapedSlide: HeroSlide = {
  id: 'palisade',
  variant: 'standard',
  eyebrow: '2027',
  headline: 'PALISADE Hybrid',
  subhead: null,
  body: null,
  offers: [],
  ctaLabel: 'Learn more',
  ctaHref: '/vehicles/palisade-hybrid-2026',
  desktopImageUrl: 'https://img.example/palisade.webp',
  mobileImageUrl: null,
  legal: null,
}

describe('offer helpers', () => {
  it('ranks finance, then cash, then lease, best value first', () => {
    const best = headlineOffer([
      offer({ offerType: 'lease', monthlyPayment: 259, termMonths: 36 }),
      offer({ offerType: 'cash', amount: 3000 }),
      offer({ offerType: 'finance', apr: 1.9, termMonths: 60 }),
      offer({ offerType: 'finance', apr: 0, termMonths: 60 }),
    ])

    expect(best?.apr).toBe(0)
    expect(offerBadgeLabel(best!)).toBe('0% APR for 60 mo')
    expect(describeOffer(offer({ offerType: 'lease', monthlyPayment: 359, termMonths: 36, dueAtSigning: 0 }))).toBe(
      '$359/mo lease for 36 months, $0 due at signing',
    )
    expect(headlineOffer(undefined)).toBeNull()
  })

  it('prefers savings or a lease over a high APR for the headline', () => {
    const best = headlineOffer([
      offer({ offerType: 'finance', apr: 5.49, termMonths: 60 }),
      offer({ offerType: 'lease', monthlyPayment: 199, termMonths: 36 }),
      offer({ offerType: 'cash', amount: 1000 }),
    ])

    expect(best?.offerType).toBe('cash')
  })
})

describe('hero offer slide', () => {
  it('builds a slide from the best offer across the lineup', () => {
    const slide = buildOfferSlide([
      withOffers('kona-2026', [offer({ offerType: 'cash', amount: 1500 })]),
      withOffers('tucson-2026', [offer({ offerType: 'finance', apr: 0, termMonths: 60 })]),
    ])

    expect(slide).toMatchObject({
      variant: 'offer',
      headline: '2026 TUCSON',
      offers: [{ amount: '0%', details: 'APR financing for up to 60 months' }],
      ctaHref: '/vehicles/tucson-2026#offers',
      imageFit: 'contain',
    })
    expect(slide?.body).toContain('Through Jan 4, 2027.')
  })

  it('adds the offer slide second only when the site has no offer slide', () => {
    const lineup = [withOffers('tucson-2026', [offer({ offerType: 'cash', amount: 2000 })])]

    expect(withOfferSlide([scrapedSlide, { ...scrapedSlide, id: 'b' }], lineup).map((s) => s.id)).toEqual([
      'palisade',
      'offer-tucson-2026',
      'b',
    ])
    expect(withOfferSlide([{ ...scrapedSlide, variant: 'offer' }], lineup)).toHaveLength(1)
    expect(withOfferSlide([], lineup)).toEqual([])
  })
})
