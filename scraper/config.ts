/**
 * Single source of truth for everything site-specific: URLs, JSON API endpoints,
 * DOM selectors, ID mapping, politeness/retry settings and safety thresholds.
 *
 * When hyundaiusa.com changes, this is normally the only file you need to edit.
 * Run `npm run scrape:discover` to see which JSON endpoints the pages call today.
 */

const readList = (value: string | undefined, fallback: string[]) =>
  value
    ? value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : fallback

const readNumber = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

export const BASE_URL = 'https://www.hyundaiusa.com'

export const scraperConfig = {
  baseUrl: BASE_URL,

  // A current desktop Chrome UA. Update occasionally to match a recent Chrome release.
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'en-US',
  viewport: { width: 1366, height: 900 },

  timeouts: {
    // The site keeps analytics requests open forever, so never wait for "networkidle".
    navigationMs: 45_000,
    selectorMs: 20_000,
    apiMs: 30_000,
  },

  // Random pause between requests to the site so we never hammer it.
  politeDelayMs: { min: readNumber(process.env.SCRAPER_DELAY_MIN_MS, 1_500), max: readNumber(process.env.SCRAPER_DELAY_MAX_MS, 3_500) },

  retry: { attempts: 4, baseDelayMs: 1_000, maxDelayMs: 15_000 },

  // Visited first so the browser context gets the site's cookies before API calls.
  warmupUrl: `${BASE_URL}/us/en`,

  /** JSON APIs the site itself uses. Preferred over DOM parsing. */
  api: {
    /** All current models: name, year, body style, starting MSRP, image, page path. */
    modelList: `${BASE_URL}/var/hyundai/services/byo.build.json`,
    /** Trims + powertrains (price, hp, mpg, seats) for one model. `vlpPath` comes from the model list. */
    modelOptions: (vlpPath: string) =>
      `${BASE_URL}/var/hyundai/services/buildoptions.byo-options.json?model=${encodeURIComponent(vlpPath)}`,
    /** Regional lease / APR / cash offers + special programs. Offers vary by ZIP. */
    offersByZip: (zip: string) =>
      `${BASE_URL}/var/hyundai/services/incentiveAws.featuredOfferByZip.service?brand=hyundai&zip=${encodeURIComponent(zip)}`,
    /** Scene7 adaptive video set -> list of progressive MP4 renditions (JSONP). */
    videoSet: (serverUrl: string, asset: string) => `${serverUrl}${asset}?req=set,json`,
  },

  /** Tallest hero video rendition to use. 1080p is ~10 MB per 15 s; 720p is about half. */
  heroVideoMaxHeight: readNumber(process.env.SCRAPER_HERO_VIDEO_MAX_HEIGHT, 1080),

  /** HTML pages: used for DOM fallback, upcoming launches and failure screenshots. */
  pages: {
    home: `${BASE_URL}/us/en`,
    vehicles: `${BASE_URL}/us/en/vehicles`,
    offers: `${BASE_URL}/us/en/offers`,
    /** Model page ("VLP"): hero video + trim walkthrough cards. */
    model: (slug: string) => `${BASE_URL}/us/en/vehicles/${slug}`,
  },

  /** Viewports used to read the homepage hero, which serves a different image crop per screen size. */
  heroViewports: {
    desktop: { width: 1920, height: 1080 },
    mobile: { width: 390, height: 844 },
  },

  /** DOM selectors. Only used when the JSON API is unavailable, or for data that has no API. */
  selectors: {
    // Model cards in the global "Vehicles" nav (fallback for the model list API).
    modelCard: '.gn-v3-vehicle-inner',
    modelCardLink: 'a.gn-v3-vehicle-details-link',
    modelCardMsrp: '.gn-v3-vehicle-msrp-value',
    modelCardShownPrice: '.gn-v3-vehicle-msrp-shown-value',
    modelCardImage: 'img',
    // "Future vehicles" cards: new launches and concepts (no API exists for these).
    upcomingCard: '.gn-v3-vehicle-card-inner',
    upcomingHeadline: '.gn-v3-vehicle-card-headline-copy',
    upcomingEyebrow: '.gn-v3-vehicle-card-eyebrow',
    upcomingNote: '.tooltip-text',
    upcomingImage: 'img.gn-v3-vehicle-card-image',
    upcomingLink: '.gn-v3-vehicle-card-button a',
    // Homepage hero carousel (no API: slides are server-rendered into the page).
    heroSlide: '.hero-carousel-v3 .hcs-v3',
    heroBackground: '.hcs-v3-media-background',
    heroEyebrow: '.hcs-v3-content-title-copy',
    heroHeadline: '.hcs-v3-content-headline-copy',
    heroSubhead: '.hcs-v3-content-subhead-copy',
    heroBody: '.hcs-v3-content-copy-copy',
    heroOffer: '.hcs-v3-content-offer',
    heroOfferAmount: '.hcs-v3-content-offer-amount',
    heroOfferDetails: '.hcs-v3-content-offer-details',
    heroButton: '.hcs-v3-content-buttons a',
    heroLegal: '.hcs-v3-legal-copy',
    // Model page hero (`.hero-carousel`). Some heroes are a Scene7 video player; most are a
    // responsive <picture>. `data-asset` + `data-videoserverurl` locate a video.
    modelHeroVideo: '.hero-carousel [data-asset][data-videoserverurl], [id^="hero-cinemagraph"][data-asset][data-videoserverurl]',
    modelHeroImage: '.hero-carousel .m-hero-enhanced-image source, .hero-carousel .m-hero-enhanced-image img',
    // Any other video on the model page (feature clips), used when the hero is a still image.
    modelPageVideo: '[data-asset][data-videoserverurl]',
    // Model page "Trim walkthrough" cards.
    trimSlide: '.tc4-slide',
    trimName: '.tc4-item-name',
    trimDescription: '.tc4-item-name-desc',
    trimPrice: '.tc4-price-number',
    trimSwatch: '.tc4-swatch',
    trimSpec: '.tc4-list-item',
    trimSpecHidden: '.modal-temp-content, .tooltip-content, [role="dialog"], button, sup',
    // "Hyundai SmartSense" carousel: a `.cc-container` whose `.cc-section` heading names it.
    smartSenseContainer: '.cc-container',
    smartSenseHeading: '.cc-section',
    smartSenseSlide: '.cc-slide',
    smartSenseTitle: '.cc-title',
    smartSenseDescription: '.cc-desc',
    smartSenseImage: '.cc-image img',
    // "Safety/SmartSense" specs table (per-trim availability), used when a page has no carousel.
    safetyTableContent: '.sa-item-content',
    safetyTableSubTitle: '.sa-item-sub-title',
    safetyTableRow: '.sa-item-row',
    safetyTableFeature: '.sa-feature-title',
    safetyTableValue: '.sa-feature-value',
  },

  /** ZIP codes used to sample regional offers. Comma separated in OFFERS_ZIPS. */
  offersZips: readList(process.env.OFFERS_ZIPS, ['92708']),

  /**
   * Model page slug -> existing vehicle_catalog id. IDs are stable keys used by the
   * app (detail content, comparisons, saved UI state), so they stay the same when a
   * model year rolls over; the `year` column carries the actual model year.
   * Slugs not listed here get the id `<slug>-<modelYear>`.
   */
  vehicleIdOverrides: {
    'elantra-hybrid': 'elantra-hybrid-2026',
    elantra: 'elantra-2026',
    'elantra-n': 'elantra-n-2026',
    'sonata-hybrid': 'sonata-hybrid-2026',
    'sonata-hev': 'sonata-hybrid-2026',
    sonata: 'sonata-2026',
    'tucson-hybrid': 'tucson-hybrid-2026',
    'tucson-plug-in-hybrid': 'tucson-phev-2026',
    tucson: 'tucson-2026',
    'ioniq-5': 'ioniq-5-2026',
    'ioniq-5-n': 'ioniq-5-n-2025',
    'ioniq-6': 'ioniq-6-2025',
    'ioniq-9': 'ioniq-9-2026',
    'santa-fe-hybrid': 'santa-fe-hybrid-2026',
    'santa-fe': 'santa-fe-2026',
    'palisade-hybrid': 'palisade-hybrid-2026',
    palisade: 'palisade-2026',
    venue: 'venue-2026',
    kona: 'kona-2026',
    'santa-cruz': 'santa-cruz-2026',
  } as Record<string, string>,

  /** Rows maintained by hand (not on the site). The scraper never deactivates these. */
  manualVehicleIds: ['vision-concepts-2026'],

  safety: {
    /** Abort without writing if fewer production vehicles than this are scraped. */
    minVehicles: readNumber(process.env.SCRAPER_MIN_VEHICLES, 10),
    /** Abort if the scrape would deactivate more than this share of currently active vehicles. */
    maxVehicleDropRatio: 0.3,
    /** Abort offers sync if fewer offers than this are found (0 would wipe all offers). */
    minOffers: readNumber(process.env.SCRAPER_MIN_OFFERS, 1),
    maxOfferDropRatio: 0.8,
    /** Fail the run if more than this share of model option requests fail. */
    maxFailedModelRatio: 0.25,
    minPrice: 10_000,
    maxPrice: 250_000,
    /** Hero slides are optional: below this many, the hero table is left untouched. */
    minHeroSlides: 1,
  },

  db: {
    upsertBatchSize: 25,
    connectAttempts: 6,
    connectBaseDelayMs: 2_000,
  },

  embeddings: {
    batchSize: 64,
    maxAttempts: 6,
    baseDelayMs: 2_000,
  },

  artifactsDir: process.env.SCRAPER_ARTIFACTS_DIR ?? 'artifacts',
}

export type ScraperConfig = typeof scraperConfig
