export type VehicleCategory =
  | 'Hybrid and EV'
  | 'SUVs'
  | 'Sedans'
  | 'Performance'
  | 'Future Vehicles'

export type Vehicle = {
  id: string
  year: number
  model: string
  baseModelId: string
  category: VehicleCategory
  collections: VehicleCategory[]
  powertrain: string
  msrp: number
  shownPrice: number
  href: string
  blurb: string
  color: string
  tagline?: string
  mpg?: string
  horsepower?: number
  seating?: number
  cargoVolume?: string
  drivetrain?: string
  heroVideoUrl?: string
  heroPosterUrl?: string
  awards?: Array<{ title: string; description: string }>
  faqs?: Array<{ question: string; answer: string }>
  safetyFeatures?: Array<{
    slug: string
    name: string
    description: string
    availability: 'standard_all_trims' | 'standard_select_trims' | 'optional'
  }>
  hybridAdvantages?: Array<{ title: string; description: string }>
  electricAdvantages?: Array<{ title: string; description: string }>
  trims?: Array<{ name: string; msrp: number; keySpecs: string[] }>
  sourceImageUrl?: string
}

export const primaryNav = [
  'Vehicles',
  'Shopping Tools',
  'Search Inventory',
  'Build & Price',
  'Request a Quote',
]

export const utilityLinks = [
  'Compare All Vehicles',
  'Certified Used Vehicles',
  'Hybrid and EV Advantage',
]

export const categories: VehicleCategory[] = [
  'Hybrid and EV',
  'SUVs',
  'Sedans',
  'Performance',
  'Future Vehicles',
]

export const quickPrompts = [
  'Show me electric models under $40k',
  'Which SUVs are hybrid?',
  'Find performance-focused options',
  'Compare Tucson and Santa Fe',
]

export const shoppingActions = [
  {
    title: 'Search Inventory',
    description: 'Browse available vehicles and filter by body style, powertrain, and price.',
  },
  {
    title: 'Build & Price',
    description: 'Configure trims, compare feature mixes, and estimate the shown price range.',
  },
  {
    title: 'Request a Quote',
    description: 'Start a dealer-led follow-up flow once a model shortlist is ready.',
  },
]

export const chatIntro = {
  title: 'HeyHyundai',
  note:
    'By messaging HeyHyundai, you are talking to an AI assistant. Responses should be reviewed before use in a live sales flow.',
  welcome: 'Welcome to HeyHyundai. Ask for a body style, budget, or powertrain and the page will adjust for you.',
}

const PALISADE_HERO_VIDEO =
  'https://s7d1.scene7.com/is/content/hyundai/2026-fifa-hp-palisade-atlas-PROFILE-16x9-v2-0x720-2500k'

const PALISADE_HERO_POSTER =
  'https://s7d1.scene7.com/is/image/hyundai/2026-FIFA-hp-desktop-poster-16x9-v2?wid=1600&hei=900&fmt=webp&fit=constrain,1'

export const vehicles: Vehicle[] = [
  {
    id: 'elantra-hybrid-2026',
    year: 2026,
    model: 'ELANTRA Hybrid',
    baseModelId: 'elantra',
    category: 'Hybrid and EV',
    collections: ['Hybrid and EV', 'Sedans'],
    powertrain: 'Hybrid sedan',
    msrp: 25450,
    shownPrice: 29800,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/elantra-hybrid',
    blurb: 'Compact hybrid sedan with value-oriented pricing and commuter efficiency.',
    color: 'linear-gradient(135deg, #8ea7bb 0%, #d2dce4 52%, #7e8ea0 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-elantra-hev-limited-fwd-ecotronic-gray-pearl-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'elantra-2026',
    year: 2026,
    model: 'ELANTRA',
    baseModelId: 'elantra',
    category: 'Sedans',
    collections: ['Sedans'],
    powertrain: 'Gas compact sedan',
    msrp: 22625,
    shownPrice: 27175,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/elantra',
    blurb: 'Core compact sedan for buyers prioritizing value, efficiency, and a familiar four-door footprint.',
    color: 'linear-gradient(135deg, #56616f 0%, #c5ced7 50%, #2f3945 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-elantra-limited-fwd-ultimate-red-pearl-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'sonata-hybrid-2026',
    year: 2026,
    model: 'SONATA Hybrid',
    baseModelId: 'sonata',
    category: 'Sedans',
    collections: ['Hybrid and EV', 'Sedans'],
    powertrain: 'Hybrid midsize sedan',
    msrp: 29200,
    shownPrice: 38250,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/sonata-hev',
    blurb: 'Larger hybrid sedan positioned for drivers who want comfort with fuel savings.',
    color: 'linear-gradient(135deg, #9fa7b2 0%, #ebedf0 48%, #7b838d 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-sonata-hev-limited-fwd-aero-silver-metallic-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'sonata-2026',
    year: 2026,
    model: 'SONATA',
    baseModelId: 'sonata',
    category: 'Sedans',
    collections: ['Sedans'],
    powertrain: 'Gas midsize sedan',
    msrp: 27450,
    shownPrice: 36050,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/sonata',
    blurb: 'Midsize sedan choice for shoppers who want more cabin room and a more upscale daily-driver profile.',
    color: 'linear-gradient(135deg, #66707d 0%, #d6dde3 50%, #37424d 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-sonata-n-line-fwd-serenity-white-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'tucson-hybrid-2026',
    year: 2026,
    model: 'TUCSON Hybrid',
    baseModelId: 'tucson',
    category: 'SUVs',
    collections: ['Hybrid and EV', 'SUVs'],
    powertrain: 'Hybrid SUV',
    msrp: 32450,
    shownPrice: 42075,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/tucson-hybrid',
    blurb: 'Popular electrified SUV balancing cabin space, efficiency, and family usability.',
    color: 'linear-gradient(135deg, #1f2a33 0%, #5b6771 52%, #0d1217 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-tucson-hev-limited-awd-ash-black-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'tucson-phev-2026',
    year: 2026,
    model: 'TUCSON Plug-in Hybrid',
    baseModelId: 'tucson',
    category: 'Hybrid and EV',
    collections: ['Hybrid and EV', 'SUVs'],
    powertrain: 'Plug-in hybrid SUV',
    msrp: 40325,
    shownPrice: 48550,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/tucson-plug-in-hybrid',
    blurb: 'Plug-in SUV choice for shoppers who want electric commuting with SUV range flexibility.',
    color: 'linear-gradient(135deg, #7a6756 0%, #c9b299 50%, #5c483b 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-tucson-phev-limited-awd-cashmere-bronze-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'ioniq-5-2026',
    year: 2026,
    model: 'IONIQ 5',
    baseModelId: 'ioniq-5',
    category: 'Hybrid and EV',
    collections: ['Hybrid and EV', 'SUVs'],
    powertrain: 'Battery electric crossover',
    msrp: 35000,
    shownPrice: 45075,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/ioniq-5',
    blurb: 'Dedicated EV crossover with angular styling and one of the strongest EV identities in the lineup.',
    color: 'linear-gradient(135deg, #d7d6ca 0%, #f4efe6 50%, #a69f90 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-ioniq-5-limited-rwd-gravity-gold-matte-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'ioniq-5-n-2025',
    year: 2025,
    model: 'IONIQ 5 N',
    baseModelId: 'ioniq-5',
    category: 'Performance',
    collections: ['Hybrid and EV', 'SUVs', 'Performance'],
    powertrain: 'High-performance battery EV',
    msrp: 66200,
    shownPrice: 66200,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/ioniq-5-n',
    blurb: 'Performance EV halo model for enthusiasts prioritizing acceleration and track-focused tuning.',
    color: 'linear-gradient(135deg, #7bb1d8 0%, #b7d0ea 48%, #45759a 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-ioniq-5-n-performance-blue-matte-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'tucson-2026',
    year: 2026,
    model: 'TUCSON',
    baseModelId: 'tucson',
    category: 'SUVs',
    collections: ['SUVs'],
    powertrain: 'Gas SUV',
    msrp: 29450,
    shownPrice: 39425,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/tucson',
    blurb: 'Core Hyundai SUV with broad trim coverage and a strong value-to-space balance.',
    color: 'linear-gradient(135deg, #34424f 0%, #7c8f9f 52%, #17212a 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-tucson-hev-limited-awd-ash-black-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'santa-fe-hybrid-2026',
    year: 2026,
    model: 'SANTA FE Hybrid',
    baseModelId: 'santa-fe',
    category: 'SUVs',
    collections: ['Hybrid and EV', 'SUVs'],
    powertrain: 'Three-row hybrid SUV',
    msrp: 36400,
    shownPrice: 48700,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/santa-fe-hybrid',
    blurb: 'Boxier hybrid SUV with family-oriented space and road-trip practicality.',
    color: 'linear-gradient(135deg, #6e7a79 0%, #bbc7c6 52%, #404b4a 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-santa-fe-hev-calligraphy-ultimate-red-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'santa-fe-2026',
    year: 2026,
    model: 'SANTA FE',
    baseModelId: 'santa-fe',
    category: 'SUVs',
    collections: ['SUVs'],
    powertrain: 'Three-row SUV',
    msrp: 35050,
    shownPrice: 47600,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/santa-fe',
    blurb: 'Three-row SUV with boxier proportions, flexible cargo space, and family-first packaging.',
    color: 'linear-gradient(135deg, #606a67 0%, #bfc8c5 52%, #3d4644 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-santa-fe-ice-calligraphy-earthy-brass-matte-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'ioniq-6-2025',
    year: 2025,
    model: 'IONIQ 6',
    baseModelId: 'ioniq-6',
    category: 'Sedans',
    collections: ['Hybrid and EV', 'Sedans'],
    powertrain: 'Battery electric sedan',
    msrp: 37850,
    shownPrice: 51100,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/ioniq-6',
    blurb: 'Aerodynamic EV sedan aimed at range-conscious buyers who prefer a lower profile body.',
    color: 'linear-gradient(135deg, #ccd8eb 0%, #edf3fb 50%, #90a7c5 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-ioniq-6-limited-rwd-transmission-blue-pearl-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'palisade-2026',
    year: 2026,
    model: 'PALISADE',
    baseModelId: 'palisade',
    category: 'SUVs',
    collections: ['SUVs'],
    powertrain: 'Three-row SUV',
    msrp: 39435,
    shownPrice: 54560,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/palisade',
    blurb: 'Large three-row SUV focused on comfort, space, and higher-end family utility.',
    color: 'linear-gradient(135deg, #696c63 0%, #d0d3c5 50%, #45483f 100%)',
    heroVideoUrl: PALISADE_HERO_VIDEO,
    heroPosterUrl: PALISADE_HERO_POSTER,
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-palisade-hev-calligraphy-fwd-robust-emerald-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'palisade-hybrid-2026',
    year: 2026,
    model: 'PALISADE Hybrid',
    baseModelId: 'palisade',
    category: 'SUVs',
    collections: ['Hybrid and EV', 'SUVs'],
    powertrain: 'Large hybrid SUV',
    msrp: 44160,
    shownPrice: 56780,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/palisade-hybrid',
    blurb: 'Premium family SUV with hybrid positioning and a higher feature ceiling.',
    color: 'linear-gradient(135deg, #7c8072 0%, #c7c8b3 50%, #4d5146 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-palisade-hev-calligraphy-ecotronic-gray-pearl-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'ioniq-9-2026',
    year: 2026,
    model: 'IONIQ 9',
    baseModelId: 'ioniq-9',
    category: 'Hybrid and EV',
    collections: ['Hybrid and EV', 'SUVs'],
    powertrain: 'Large battery electric SUV',
    msrp: 58955,
    shownPrice: 74990,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/ioniq-9',
    blurb: 'Larger EV flagship for shoppers who want electric space and a premium road presence.',
    color: 'linear-gradient(135deg, #6f7b8d 0%, #bec7d2 52%, #495363 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-ioniq-9-calligraphy-awd-cosmic-blue-pearl-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'venue-2026',
    year: 2026,
    model: 'VENUE',
    baseModelId: 'venue',
    category: 'SUVs',
    collections: ['SUVs'],
    powertrain: 'Subcompact SUV',
    msrp: 20550,
    shownPrice: 22825,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/venue',
    blurb: 'Entry-point SUV for budget-conscious buyers who want a city-friendly footprint.',
    color: 'linear-gradient(135deg, #9c272b 0%, #d45d5c 48%, #61191d 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2024-venue-limited-ultimate-red-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'kona-2026',
    year: 2026,
    model: 'KONA',
    baseModelId: 'kona',
    category: 'SUVs',
    collections: ['SUVs'],
    powertrain: 'Subcompact crossover',
    msrp: 25500,
    shownPrice: 32535,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/kona',
    blurb: 'Compact crossover with youthful styling and a low barrier to entry.',
    color: 'linear-gradient(135deg, #b65b1f 0%, #e48d44 50%, #6e3211 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-kona-ice-limited-fwd-soultronic-orange-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'santa-cruz-2026',
    year: 2026,
    model: 'SANTA CRUZ',
    baseModelId: 'santa-cruz',
    category: 'SUVs',
    collections: ['SUVs'],
    powertrain: 'Sport adventure vehicle',
    msrp: 29750,
    shownPrice: 43700,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/santa-cruz',
    blurb: 'Adventure-oriented pickup alternative with SUV comfort and open-bed flexibility.',
    color: 'linear-gradient(135deg, #7f98ab 0%, #d7e1ea 50%, #506272 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2025-santa-cruz-limited-fwd-blue-stone-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'elantra-n-2026',
    year: 2026,
    model: 'ELANTRA N',
    baseModelId: 'elantra',
    category: 'Performance',
    collections: ['Performance', 'Sedans'],
    powertrain: 'Performance sedan',
    msrp: 35100,
    shownPrice: 42000,
    href: 'https://www.hyundaiusa.com/us/en/vehicles/elantra-n',
    blurb: 'Performance sedan entry point for drivers who want sharper handling without moving to an SUV.',
    color: 'linear-gradient(135deg, #7a8aa0 0%, #dde4ec 52%, #425064 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2024-elantra-n-8dct-performance-blue-global-nav?qlt=85&hei=600&fmt=webp-alpha',
  },
  {
    id: 'vision-concepts-2026',
    year: 2026,
    model: 'Future Concepts',
    baseModelId: 'future-concepts',
    category: 'Future Vehicles',
    collections: ['Future Vehicles'],
    powertrain: 'Concept and announcement stream',
    msrp: 0,
    shownPrice: 0,
    href: 'https://www.hyundaiusa.com/us/en',
    blurb: 'Upcoming concept surfaces and future-facing announcements previewed in the navigation carousel.',
    color: 'linear-gradient(135deg, #26303b 0%, #52667a 52%, #101820 100%)',
    sourceImageUrl:
      'https://s7d1.scene7.com/is/image/hyundai/2026-boulder-mountain-rq3-ret-ks-future-vehicles:2560-2560x872?qlt=85,0&fmt=webp',
  },
]

export const storageRecommendations = [
  {
    title: 'Structured catalog',
    recommendation:
      'Store canonical vehicle records, prices, categories, URLs, and crawl metadata in a relational database.',
  },
  {
    title: 'Semantic retrieval',
    recommendation:
      'Store text embeddings for descriptions, FAQ chunks, dealership snippets, and transcripts in a vector index.',
  },
  {
    title: 'Images',
    recommendation:
      'Keep raw images in object storage and store image captions, OCR text, and multimodal embeddings separately.',
  },
]
