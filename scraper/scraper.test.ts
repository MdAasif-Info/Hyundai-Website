import { describe, expect, it, vi } from 'vitest'
import { normalizeHeroSlides, parseBackgroundUrl, type RawHeroSlide } from './extractors/hero.ts'
import { chooseVideo, mergeSiteTrims, parseScene7Jsonp, pickLargestImage, pickRenditionId, type SiteTrim } from './extractors/modelPage.ts'
import { parseOffersPayload, readDueAtSigning, toIsoDate } from './extractors/offers.ts'
import { buildSafetyLibrary, featuresFromSafetyTable, parseSmartSenseCards, type SafetyTableRow } from './extractors/smartSense.ts'
import { selectCurrentModels, summarizeOptions, vehicleIdFor } from './extractors/vehicles.ts'
import { canonicalJson, contentHash } from './hash.ts'
import { planSync, type ExistingRow } from './plan.ts'
import { RetryableError, withRetry } from './retry.ts'
import { checkDeactivationGate, checkScrapeGate, checkShrinkGate } from './validate.ts'

describe('contentHash', () => {
  it('ignores key order and undefined values but changes with content', () => {
    const a = contentHash({ model: 'TUCSON', msrp: 29700, trims: [{ name: 'SE', msrp: 29700 }], tagline: undefined })
    const b = contentHash({ trims: [{ msrp: 29700, name: 'SE' }], msrp: 29700, model: 'TUCSON' })
    expect(a).toBe(b)
    expect(contentHash({ model: 'TUCSON', msrp: 29701, trims: [{ name: 'SE', msrp: 29700 }] })).not.toBe(a)
    expect(canonicalJson([1, undefined])).toBe('[1,null]')
  })
})

describe('planSync', () => {
  const row = (id: string, contentHash: string) => ({ id, contentHash })
  const existing = new Map<string, ExistingRow>([
    ['same', { contentHash: 'h1', isActive: true }],
    ['changed', { contentHash: 'old', isActive: true }],
    ['revived', { contentHash: 'h3', isActive: false }],
    ['gone', { contentHash: 'h4', isActive: true }],
    ['manual', { contentHash: null, isActive: true }],
    ['failed-today', { contentHash: 'h5', isActive: true }],
    ['already-inactive', { contentHash: 'h6', isActive: false }],
  ])

  it('classifies rows and only deactivates unseen, active, deactivatable rows', () => {
    const plan = planSync([row('same', 'h1'), row('changed', 'new'), row('revived', 'h3'), row('fresh', 'h9')], existing, {
      canDeactivate: (id) => id !== 'manual',
      protectedIds: ['failed-today'],
    })

    expect(plan.insert.map((r) => r.id)).toEqual(['fresh'])
    expect(plan.update.map((r) => r.id)).toEqual(['changed'])
    expect(plan.reactivate.map((r) => r.id)).toEqual(['revived'])
    expect(plan.unchanged.map((r) => r.id)).toEqual(['same'])
    expect(plan.deactivate).toEqual(['gone'])
  })

  it('never deactivates when the scope was not fully scraped', () => {
    const plan = planSync([], existing, { canDeactivate: () => false })
    expect(plan.deactivate).toEqual([])
  })
})

describe('safety gates', () => {
  const base = { productionVehicles: 20, invalidVehicles: 0, totalVehicles: 25, modelRequests: 20, failedModelRequests: 0 }

  it('passes a healthy scrape', () => {
    expect(checkScrapeGate(base)).toBeNull()
  })

  it('aborts on zero records, too few vehicles, mostly-invalid data or many failed requests', () => {
    expect(checkScrapeGate({ ...base, totalVehicles: 0, productionVehicles: 0 })).toMatch(/zero vehicles/)
    expect(checkScrapeGate({ ...base, productionVehicles: 3 })).toMatch(/valid production vehicles/)
    expect(checkScrapeGate({ ...base, invalidVehicles: 10 })).toMatch(/failed validation/)
    expect(checkScrapeGate({ ...base, failedModelRequests: 8 })).toMatch(/requests failed/)
  })

  it('limits mass deactivation and shrinking offer sets', () => {
    expect(checkDeactivationGate('vehicles', 20, 2, 0.3)).toBeNull()
    expect(checkDeactivationGate('vehicles', 20, 10, 0.3)).toMatch(/deactivate 10\/20/)
    expect(checkShrinkGate('offers', 100, 0, 1, 0.8)).toMatch(/only 0 found/)
    expect(checkShrinkGate('offers', 100, 10, 1, 0.8)).toMatch(/drop over 80%/)
    expect(checkShrinkGate('offers', 100, 90, 1, 0.8)).toBeNull()
  })
})

describe('vehicle extraction helpers', () => {
  it('keeps one current model per page slug and skips year-prefixed archive pages', () => {
    const selected = selectCurrentModels([
      { modelYear: '2026', modelName: 'TUCSON', pathToVLP: '/content/hyundai/com/us/en/vehicles/tucson' },
      { modelYear: '2025', modelName: 'TUCSON', pathToVLP: '/content/hyundai/com/us/en/vehicles/2025-tucson' },
      { modelYear: '2027', modelName: 'SONATA', pathToVLP: '/content/hyundai/com/us/en/vehicles/sonata' },
    ])
    expect(selected.map((s) => `${s.slug}:${s.model.modelYear}`)).toEqual(['tucson:2026', 'sonata:2027'])
  })

  it('keeps stable ids for known models across model years', () => {
    expect(vehicleIdFor('sonata', 2027)).toBe('sonata-2026')
    expect(vehicleIdFor('tucson-plug-in-hybrid', 2027)).toBe('tucson-phev-2026')
    expect(vehicleIdFor('brand-new-model', 2028)).toBe('brand-new-model-2028')
  })

  it('summarizes trims from powertrain prices and specs', () => {
    const summary = summarizeOptions({
      trim: [
        { trimName: 'Limited', powerTrain: [{ price: '39675', driveTrain: 'AWD', horsePower: '187', noOfSeats: '5' }] },
        { trimName: 'SE', wheelSize: ' 17-inch', powerTrain: [{ price: '29700', driveTrain: 'FWD', mpgText: '25 City/33 Hwy' }, { price: '31200', driveTrain: 'AWD' }] },
        { trimName: 'No price', powerTrain: [{ price: null }] },
      ],
    })
    expect(summary.trims.map((t) => [t.name, t.msrp])).toEqual([['SE', 29700], ['Limited', 39675]])
    expect(summary.trims[0].keySpecs).toEqual(expect.arrayContaining(['FWD / AWD', '25 City/33 Hwy', '17-inch wheels']))
    expect(summary).toMatchObject({ horsepower: 187, seating: 5, drivetrain: 'AWD / FWD' })
  })
})

describe('parseOffersPayload', () => {
  const payload = {
    status: 'success',
    data: [
      {
        state: 'CA',
        landingPageUrl: 'https://www.hyundaiusa.com/us/en/offers',
        years: [
          {
            modelYear: 2026,
            vehicles: [
              {
                modelName: 'Tucson',
                cardOrder: {
                  lease1: { offerType: 'LEASE', modelName: 'Tucson', modelYear: 2026, trimName: 'SE', drivetrainName: 'FWD', monthlyPayment: 359, term: 36, dueAtSigning: 0, startDate: '12/05/2026', endDate: '01/04/2027', incentiveNumber: 'L1', offerDetails: '<p>Lease terms</p>' },
                  lowApr: { offerType: 'APR', modelName: 'Tucson', modelYear: 2026, trimName: 'ALL', apr: 0, term: 60, startDate: '12/01/2026', endDate: '01/04/2027', incentiveNumber: 'A1' },
                  maxSavings: 3000,
                  offersCounts: { lease: 1 },
                },
              },
            ],
          },
        ],
        specialPrograms: [{ title: 'Military Program', rebateAmount: 500, startDate: '12/01/2026', endDate: '01/04/2027', incentiveNumber: 'S1' }],
      },
    ],
  }

  it('maps offer cards and special programs with ISO dates and linked vehicles', () => {
    const { offers, regions } = parseOffersPayload(payload, (name) => (name === 'Tucson' ? 'tucson-2026' : null))
    expect(regions).toEqual(['CA'])
    expect(offers).toHaveLength(3)

    const lease = offers.find((o) => o.offerType === 'lease')
    expect(lease).toMatchObject({
      vehicleId: 'tucson-2026',
      variant: 'SE FWD',
      title: '$359/mo lease for 36 months, $0 due at signing',
      details: 'Lease terms',
      validFrom: '2026-12-05',
      validTo: '2027-01-04',
    })
    expect(offers.find((o) => o.offerType === 'finance')).toMatchObject({ apr: 0, termMonths: 60, variant: null })
    expect(offers.find((o) => o.offerType === 'special_program')).toMatchObject({ vehicleId: null, amount: 500 })
  })

  it('produces stable ids so unchanged offers are not re-inserted', () => {
    const first = parseOffersPayload(payload, () => null).offers.map((o) => o.id)
    const second = parseOffersPayload(payload, () => null).offers.map((o) => o.id)
    expect(second).toEqual(first)
  })

  it('rejects an unsuccessful payload instead of returning zero offers', () => {
    expect(() => parseOffersPayload({ status: 'error', data: [] }, () => null)).toThrow(/no data/)
    expect(toIsoDate('2027-01-04')).toBeNull()
  })

  it('takes the amount due at signing from the offer text when the API field disagrees', () => {
    expect(readDueAtSigning({ header: "For 36 months, $0 first month's payment, and $0 due at lease signing", dueAtSigning: 359 })).toBe(0)
    expect(readDueAtSigning({ header: 'For 36 months with $3,999 due at lease signing', dueAtSigning: 3999 })).toBe(3999)
    expect(readDueAtSigning({ header: 'Lease special', dueAtSigning: 2500 })).toBe(2500)
  })
})

describe('withRetry', () => {
  it('retries transient errors and honours Retry-After hints', async () => {
    const onRetry = vi.fn()
    let calls = 0
    const result = await withRetry(
      async () => {
        calls += 1
        if (calls < 3) throw new RetryableError('busy', 1)
        return 'ok'
      },
      { attempts: 4, baseDelayMs: 10_000, maxDelayMs: 10_000, onRetry },
    )
    expect(result).toBe('ok')
    expect(onRetry).toHaveBeenCalledTimes(2)
    expect(onRetry.mock.calls[0][0].delayMs).toBe(1)
  })

  it('fails fast on permanent errors', async () => {
    let calls = 0
    await expect(
      withRetry(
        async () => {
          calls += 1
          throw new Error('404')
        },
        { attempts: 5, baseDelayMs: 1, maxDelayMs: 1, shouldRetry: () => false },
      ),
    ).rejects.toThrow('404')
    expect(calls).toBe(1)
  })
})

describe('normalizeHeroSlides', () => {
  const raw = (overrides: Partial<RawHeroSlide>): RawHeroSlide => ({
    className: 'hcs-v3 hcs-v3-standard',
    background: 'url("//s7d1.scene7.com/is/image/hyundai/palisade-1920-2560?wid=2560")',
    eyebrow: '2027',
    headline: 'PALISADE  Hybrid',
    subhead: 'Three rows.',
    body: '',
    offers: [],
    ctaLabel: 'Learn more',
    ctaHref: '/us/en/vehicles/palisade-hybrid',
    legal: '',
    ...overrides,
  })

  it('removes carousel loop duplicates, absolutizes URLs and pairs mobile crops by slide', () => {
    const offerSlide = raw({
      className: 'hcs-v3 hcs-v3-offer-2-up',
      eyebrow: 'SANTA FE and TUCSON',
      headline: '',
      offers: [{ amount: ' 0% ', details: 'APR financing' }],
      ctaHref: '/us/en/offers',
      background: 'url("//s7d1.scene7.com/is/image/hyundai/winter-1440-1919")',
    })
    const slides = normalizeHeroSlides(
      [offerSlide, raw({}), raw({}), raw({ background: '' })],
      [raw({ subhead: 'Shorter mobile copy.', background: 'url("//s7d1.scene7.com/is/image/hyundai/palisade-360-639")' })],
    )

    expect(slides).toHaveLength(2)
    expect(slides.map((s) => s.position)).toEqual([0, 1])
    expect(slides[0]).toMatchObject({
      variant: 'offer',
      offers: [{ amount: '0%', details: 'APR financing' }],
      ctaHref: 'https://www.hyundaiusa.com/us/en/offers',
      mobileImageUrl: null,
    })
    expect(slides[1]).toMatchObject({
      variant: 'standard',
      headline: 'PALISADE Hybrid',
      desktopImageUrl: 'https://s7d1.scene7.com/is/image/hyundai/palisade-1920-2560?wid=2560',
      mobileImageUrl: 'https://s7d1.scene7.com/is/image/hyundai/palisade-360-639',
    })
  })

  it('parses background-image values', () => {
    expect(parseBackgroundUrl("url('//a.example/x.jpg?w=1')")).toBe('https://a.example/x.jpg?w=1')
    expect(parseBackgroundUrl('none')).toBe('')
  })
})

describe('model page helpers', () => {
  const siteTrim = (overrides: Partial<SiteTrim>): SiteTrim => ({
    name: 'SE', fuelType: 'Gas', description: '', price: '', swatches: [], keySpecs: [], ...overrides,
  })

  it('enriches API trims with same-fuel site cards only, keeping API price', () => {
    const merged = mergeSiteTrims(
      [{ name: 'SE', msrp: 29700, keySpecs: ['api spec'] }, { name: 'XRT', msrp: 35000, keySpecs: ['api'] }],
      [
        siteTrim({ name: 'SE', fuelType: 'Hybrid', description: 'hybrid card', keySpecs: ['hybrid spec'] }),
        siteTrim({ name: 'SE', description: 'The base trim.', keySpecs: ['187-hp engine'], swatches: ['rgb(0, 0, 0)'] }),
      ],
      'gas',
    )
    expect(merged[0]).toEqual({
      name: 'SE', msrp: 29700, fuelType: 'Gas', description: 'The base trim.', keySpecs: ['187-hp engine'], swatches: ['rgb(0, 0, 0)'],
    })
    expect(merged[1]).toEqual({ name: 'XRT', msrp: 35000, keySpecs: ['api'], fuelType: 'Gas' })
  })

  it('resolves a Scene7 adaptive set to the tallest rendition within the limit', () => {
    const set = parseScene7Jsonp(
      '/*jsonp*/s7jsonResponse({"set":{"item":[{"v":{"id":"a-0x720-2500k","dy":"720","suffix":"mp4"}},{"v":{"id":"a-0x1080-5000k","dy":"1080","suffix":"mp4"}},{"v":{"id":"a-0x360","dy":"360","suffix":"mp4"}}]}},"");',
    )
    expect(pickRenditionId(set, 1080)).toBe('a-0x1080-5000k')
    expect(pickRenditionId(set, 800)).toBe('a-0x720-2500k')
    expect(pickRenditionId(parseScene7Jsonp('not json'), 1080)).toBeUndefined()
  })

  it('prefers the hero video, then a model clip that is not a SmartSense demo', () => {
    const clips = [{ asset: 'hyundai/SmartSense_HighBeamAssist-AVS' }, { asset: 'hyundai/2026-palisade-smartsense-AVS' }, { asset: 'hyundai/2026-palisade-cargo-AVS' }]
    expect(chooseVideo({ asset: 'hyundai/hero-AVS' }, clips, 'palisade')?.asset).toBe('hyundai/hero-AVS')
    expect(chooseVideo(null, clips, 'palisade-hybrid')?.asset).toBe('hyundai/2026-palisade-cargo-AVS')
    expect(chooseVideo(null, [{ asset: 'hyundai/2024-ioniq-n-film-AVS' }], 'ioniq-5-n')?.asset).toBe('hyundai/2024-ioniq-n-film-AVS')
    expect(chooseVideo(null, clips.slice(0, 2), 'venue')).toBeNull()
  })

  it('picks the widest responsive hero image', () => {
    expect(
      pickLargestImage(['//s7d1.scene7.com/is/image/h/hero-360?wid=639&qlt=85', '//s7d1.scene7.com/is/image/h/hero-1920?wid=2560&qlt=85', 'data:image/gif']),
    ).toBe('https://s7d1.scene7.com/is/image/h/hero-1920?wid=2560&qlt=85')
  })
})

describe('SmartSense safety features', () => {
  const card = (title: string, description: string, image = '//s7d1.scene7.com/is/image/hyundai/FCA:16-9') => ({ title, description, image })
  const tableRow = (name: string, values: Record<string, string>): SafetyTableRow => ({
    name,
    values: [{ column: '_NA_NA', value: '' }, ...Object.entries(values).map(([column, value]) => ({ column, value }))],
  })

  it('reads availability from the card wording and keeps trim-specific sentences', () => {
    const features = parseSmartSenseCards(
      [
        card('Forward Collision-Avoidance Assist (FCA)\u2060', 'Standard. Using a front camera and/or radar sensor…'),
        card('Lane Keeping Assist (LKA)', 'Standard on all trims. Helps you stay in the lane.'),
        card('Surround View Monitor (SVM)', 'Standard on Limited. Shows a bird\u2019s-eye view.'),
        card('Remote Smart Parking Assist (RSPA)', 'Available. Parks the car remotely.'),
        card('Forward Collision-Avoidance Assist (FCA)', 'Standard. Duplicate slide from the carousel loop.'),
        card('', ''),
      ],
      [],
      'TUCSON',
    )

    expect(features.map((feature) => [feature.name, feature.availability, feature.description])).toEqual([
      ['Forward Collision-Avoidance Assist (FCA)', 'standard_all_trims', 'Using a front camera and/or radar sensor…'],
      ['Lane Keeping Assist (LKA)', 'standard_all_trims', 'Helps you stay in the lane.'],
      ['Surround View Monitor (SVM)', 'standard_select_trims', 'Standard on Limited. Shows a bird\u2019s-eye view.'],
      ['Remote Smart Parking Assist (RSPA)', 'optional', 'Parks the car remotely.'],
    ])
    expect(features[0].imageUrl).toBe('https://s7d1.scene7.com/is/image/hyundai/FCA:16-9')
  })

  it('uses the specs table, or the single trim, when a card has no availability wording', () => {
    const table = [tableRow('High Beam Assist (HBA)', { 'KONA_A_SE': 'Not Available', 'KONA_B_Limited': 'Standard' })]
    const cards = [card('High Beam Assist (HBA)', 'Automatically switches your high beams.')]

    expect(parseSmartSenseCards(cards, table, 'KONA', 4)[0].availability).toBe('standard_select_trims')
    expect(parseSmartSenseCards(cards, [], 'ELANTRA N', 1)[0].availability).toBe('standard_all_trims')
  })

  it('builds features from the specs table for the right model, borrowing copy and images', () => {
    const library = buildSafetyLibrary([
      parseSmartSenseCards(
        [
          card('Blind-Spot Collision Warning (BCW)', 'Standard on SEL. Monitors your blind spots.', '//img/BCW'),
          card('Forward Collision-Avoidance Assist (FCA)', 'Standard. Brakes for you.', '//img/FCA'),
        ],
        [],
        'TUCSON',
      ),
    ])
    const table = [
      tableRow('Blind-Spot Collision Warning (BCW)', {
        'PALISADE_LA_SE': 'Standard',
        'PALISADE_TA_Calligraphy': 'Not Available',
        'PALISADE Hybrid_A_SEL': 'Not Available',
      }),
      tableRow('Forward Collision-Avoidance Assist with Car/Ped/Cyclist Detection (FCA-Ped)', {
        'PALISADE_LA_SE': 'Standard',
        'PALISADE_TA_Calligraphy': 'Standard',
      }),
      tableRow('Remote Smart Parking Assist (RSPA)', { 'PALISADE_LA_SE': 'Not Available', 'PALISADE_TA_Calligraphy': 'Not Available' }),
    ]

    const features = featuresFromSafetyTable(table, 'PALISADE', library)

    expect(features.map((feature) => [feature.name.slice(0, 40), feature.availability, feature.description, feature.imageUrl])).toEqual([
      ['Blind-Spot Collision Warning (BCW)', 'standard_select_trims', 'Standard on SE. Monitors your blind spots.', 'https://img/BCW'],
      ['Forward Collision-Avoidance Assist with ', 'standard_all_trims', 'Brakes for you.', 'https://img/FCA'],
    ])
    expect(featuresFromSafetyTable(table, 'PALISADE Hybrid', library).map((feature) => feature.name)).not.toContain(
      'Blind-Spot Collision Warning (BCW)',
    )
  })
})
