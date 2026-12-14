import batch01VehicleDetailContent from '../../server/pilots/vehicle-detail-content-batch-01.json' with { type: 'json' }
import batch02VehicleDetailContent from '../../server/pilots/vehicle-detail-content-batch-02.json' with { type: 'json' }
import batch03VehicleDetailContent from '../../server/pilots/vehicle-detail-content-batch-03.json' with { type: 'json' }
import deferredSonataVehicleDetailContent from '../../server/pilots/vehicle-detail-content-deferred-sonata.json' with { type: 'json' }
import pilotVehicleDetailContent from '../../server/pilots/vehicle-detail-content-pilot.json' with { type: 'json' }
import type { VehicleSpecKey } from '../../shared/vehicleSpecs'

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
  torque?: string
  electricMotorOutput?: string
  seating?: number
  cargoVolume?: string
  drivetrain?: string
  towingCapacity?: string
  engineDescription?: string
  performanceFeatures?: string[]
  interiorVolume?: string
  wheelSize?: string
  wirelessCharging?: boolean
  androidAutoCarPlay?: string
  bluelinkStatus?: string
  blindSpotCollisionWarning?: boolean
  heroVideoUrl?: string
  heroPosterUrl?: string
  /** Full-bleed lifestyle photo from the model page hero (used when there is no video). */
  heroImageUrl?: string
  awards?: Array<{ title: string; description: string }>
  faqs?: Array<{ question: string; answer: string }>
  safetyFeatures?: Array<{
    slug: string
    name: string
    description: string
    availability: 'standard_all_trims' | 'standard_select_trims' | 'optional'
    /** Illustration from the model page's Hyundai SmartSense carousel. */
    imageUrl?: string
  }>
  hybridAdvantages?: Array<{ title: string; description: string }>
  electricAdvantages?: Array<{ title: string; description: string }>
  trims?: VehicleTrim[]
  sourceImageUrl?: string
  /** Current offers, only present when the catalog is served from the database. */
  offers?: VehicleOffer[]
}

export type TrimFuelType = 'Gas' | 'Hybrid' | 'Plug-in Hybrid' | 'Electric'

export type VehicleTrim = {
  name: string
  msrp: number
  keySpecs: string[]
  /** One-line trim summary from the model page, e.g. "The base trim with the most affordable price." */
  description?: string
  fuelType?: TrimFuelType
  /** Exterior paint colors offered on this trim (CSS colors). */
  swatches?: string[]
}

export type VehicleOffer = {
  offerType: 'lease' | 'finance' | 'cash' | 'special_program'
  title: string
  variant: string | null
  modelYear: number | null
  region: string
  amount: number | null
  apr: number | null
  termMonths: number | null
  monthlyPayment: number | null
  dueAtSigning: number | null
  /** ISO dates (YYYY-MM-DD). */
  validFrom: string | null
  validTo: string | null
  sourceUrl: string
}

type VehicleDetailContent = Pick<
  Vehicle,
  'awards' | 'faqs' | 'safetyFeatures' | 'hybridAdvantages' | 'electricAdvantages' | 'trims'
>

type VehicleComparisonContent = Pick<
  Vehicle,
  | 'mpg'
  | 'horsepower'
  | 'torque'
  | 'electricMotorOutput'
  | 'seating'
  | 'cargoVolume'
  | 'drivetrain'
  | 'towingCapacity'
  | 'engineDescription'
  | 'performanceFeatures'
  | 'interiorVolume'
  | 'wheelSize'
  | 'wirelessCharging'
  | 'androidAutoCarPlay'
  | 'bluelinkStatus'
  | 'blindSpotCollisionWarning'
>

export type { VehicleSpecKey }

type VehicleDetailContentRecord = Partial<VehicleDetailContent> & { id: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isSafetyAvailability = (
  value: unknown,
): value is NonNullable<Vehicle['safetyFeatures']>[number]['availability'] =>
  value === 'standard_all_trims' || value === 'standard_select_trims' || value === 'optional'

const toVehicleDetailContent = (value: unknown): VehicleDetailContentRecord | null => {
  if (!isRecord(value) || typeof value.id !== 'string') {
    return null
  }

  const detailContent: VehicleDetailContentRecord = { id: value.id }

  if (Array.isArray(value.awards)) {
    detailContent.awards = value.awards as Vehicle['awards']
  }

  if (Array.isArray(value.faqs)) {
    detailContent.faqs = value.faqs as Vehicle['faqs']
  }

  if (Array.isArray(value.hybridAdvantages)) {
    detailContent.hybridAdvantages = value.hybridAdvantages as Vehicle['hybridAdvantages']
  }

  if (Array.isArray(value.electricAdvantages)) {
    detailContent.electricAdvantages = value.electricAdvantages as Vehicle['electricAdvantages']
  }

  if (Array.isArray(value.trims)) {
    detailContent.trims = value.trims as Vehicle['trims']
  }

  if (Array.isArray(value.safetyFeatures)) {
    const safetyFeatures = value.safetyFeatures
      .filter(isRecord)
      .filter((feature) => isSafetyAvailability(feature.availability))
      .map((feature) => ({
        slug: String(feature.slug ?? ''),
        name: String(feature.name ?? ''),
        description: String(feature.description ?? ''),
        availability: feature.availability as NonNullable<Vehicle['safetyFeatures']>[number]['availability'],
      }))
      .filter((feature) => feature.slug && feature.name && feature.description)

    if (safetyFeatures.length > 0) {
      detailContent.safetyFeatures = safetyFeatures
    }
  }

  return detailContent
}

const toArtifactVehicles = (artifact: unknown) => {
  if (!isRecord(artifact) || !Array.isArray(artifact.vehicles)) {
    return []
  }

  return artifact.vehicles.map(toVehicleDetailContent).filter((vehicle): vehicle is VehicleDetailContentRecord => Boolean(vehicle))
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
  'Guide me: recommend the best SUVs under $50,000',
  'Compare Tucson and Santa Fe',
  'Show me cars with 0% APR financing',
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

const vehicleDetailArtifacts = [
  pilotVehicleDetailContent,
  batch01VehicleDetailContent,
  batch02VehicleDetailContent,
  batch03VehicleDetailContent,
  deferredSonataVehicleDetailContent,
] as const

const vehicleDetailContentById = vehicleDetailArtifacts.reduce<Record<string, Partial<VehicleDetailContent>>>(
  (contentById, artifact) => {
    for (const vehicle of toArtifactVehicles(artifact)) {
      const { id, awards, faqs, safetyFeatures, hybridAdvantages, electricAdvantages, trims } = vehicle
      contentById[id] = {
        ...(awards !== undefined ? { awards } : {}),
        ...(faqs !== undefined ? { faqs } : {}),
        ...(safetyFeatures !== undefined ? { safetyFeatures } : {}),
        ...(hybridAdvantages !== undefined ? { hybridAdvantages } : {}),
        ...(electricAdvantages !== undefined ? { electricAdvantages } : {}),
        ...(trims !== undefined ? { trims } : {}),
      }
    }

    return contentById
  },
  {},
)

const canonicalHybridAdvantages: NonNullable<Vehicle['hybridAdvantages']> = [
  {
    title: 'Better MPG',
    description: 'At lower speeds, the vehicle uses more electric power and less gas.',
  },
  {
    title: 'Regenerative braking',
    description: 'Brakes convert energy into electric power, which helps recharge the battery.',
  },
  {
    title: 'Cost savings',
    description: 'Spending less at the gas pump could potentially lead to cost savings over time.',
  },
  {
    title: 'Lower emissions',
    description: 'A hybrid is partially powered by an electric battery, which can help reduce tailpipe emissions.',
  },
  {
    title: 'Hybrid performance',
    description: 'With the power and torque from a combined gas engine and electric motor, performance is both responsive and fun.',
  },
  {
    title: 'No plugging in',
    description: 'Hybrids recharge their batteries using regenerative braking and the engine, so there is no need to plug in.',
  },
]

const canonicalElectricAdvantages: NonNullable<Vehicle['electricAdvantages']> = [
  {
    title: 'State Rebates',
    description: 'Several states, local utilities, and regional programs may offer additional EV incentives.',
  },
  {
    title: 'No more stopping at the gas pump',
    description: 'Charge at home, at work, or at one of the growing number of public charging stations.',
  },
  {
    title: 'No oil changes',
    description: 'Battery-electric vehicles avoid many of the fluid-service items tied to gas powertrains.',
  },
  {
    title: 'Zero tailpipe emissions',
    description: 'Driving fully electric means no direct tailpipe emissions while you are on the road.',
  },
  {
    title: 'Quick acceleration',
    description: 'Electric motors deliver instant torque for smooth and immediate response.',
  },
  {
    title: 'Regenerative braking',
    description: 'Brakes convert energy into electricity, which helps recharge the battery while driving.',
  },
]

const sonataFamilySafetyFeatures: NonNullable<Vehicle['safetyFeatures']> = [
  {
    slug: 'blind-spot-view-monitor',
    name: 'Blind-Spot View Monitor (BVM)',
    description: 'With this available feature, a live camera feed of the lane appears on the digital instrument gauge display when you signal to change lanes.',
    availability: 'optional',
  },
]

const plugInHybridAdvantages: NonNullable<Vehicle['hybridAdvantages']> = [
  {
    title: 'Better MPG',
    description: 'Shorter drives can lean more heavily on electric assistance, helping reduce fuel use.',
  },
  {
    title: 'Regenerative braking',
    description: 'Braking energy is captured and routed back to the battery to support electric driving.',
  },
  {
    title: 'Cost savings',
    description: 'Using electric miles for everyday errands can reduce fuel spending over time.',
  },
  {
    title: 'Lower emissions',
    description: 'Plug-in hybrid driving can reduce tailpipe emissions, especially on short commutes.',
  },
  {
    title: 'Hybrid performance',
    description: 'The gas engine and electric motor work together to deliver responsive torque and flexible range.',
  },
  {
    title: 'Electric-only commuting',
    description: 'A plug-in hybrid can cover many daily drives on battery power before the gas engine is needed.',
  },
]

const visionConceptFaqs: NonNullable<Vehicle['faqs']> = [
  {
    question: 'What does Future Concepts represent in this prototype?',
    answer: 'Future Concepts is a catch-all detail route for Hyundai concept vehicles and forward-looking announcements that do not map to a single retail model page.',
  },
  {
    question: 'Can I buy one of these concept vehicles today?',
    answer: 'No. This route is informational only and is meant to preview design directions and upcoming vehicle ideas rather than current dealership inventory.',
  },
  {
    question: 'Why does this page look different from production-model detail pages?',
    answer: 'Production models can expose trims, safety feature catalogs, and retail FAQs. Future Concepts aggregates announcement-style content, so only the sections that make sense for that content stream are shown.',
  },
]

const visionConceptTracks: NonNullable<Vehicle['trims']> = [
  {
    name: 'Concept stream',
    msrp: 0,
    keySpecs: ['Prototype-only showcase', 'Future design and mobility previews', 'No retail MSRP or dealer inventory'],
  },
  {
    name: 'Announcements',
    msrp: 0,
    keySpecs: ['Launch teasers and reveal content', 'Not a production trim ladder', 'Used to preview upcoming Hyundai programs'],
  },
]

const performanceEvFaqs: NonNullable<Vehicle['faqs']> = [
  {
    question: 'What makes IONIQ 5 N different from the standard IONIQ 5?',
    answer: 'IONIQ 5 N is the high-performance version of Hyundai\'s EV crossover, tuned for sharper dynamics, higher output, and track-focused driving features.',
  },
  {
    question: 'How much power does IONIQ 5 N make?',
    answer: 'In this prototype catalog, IONIQ 5 N is listed with up to 641 hp when N Grin Boost is engaged.',
  },
  {
    question: 'Is IONIQ 5 N still fully electric?',
    answer: 'Yes. IONIQ 5 N remains a battery-electric AWD performance vehicle and is cataloged here with a 221-mile combined all-electric range.',
  },
]

const supplementalVehicleDetailContentById: Record<string, Partial<VehicleDetailContent>> = {
  'sonata-hybrid-2026': {
    safetyFeatures: sonataFamilySafetyFeatures,
    hybridAdvantages: canonicalHybridAdvantages,
  },
  'tucson-phev-2026': {
    hybridAdvantages: plugInHybridAdvantages,
  },
  'santa-fe-hybrid-2026': {
    hybridAdvantages: canonicalHybridAdvantages,
  },
  'palisade-hybrid-2026': {
    hybridAdvantages: canonicalHybridAdvantages,
  },
  'ioniq-6-2025': {
    electricAdvantages: canonicalElectricAdvantages,
  },
  'ioniq-5-n-2025': {
    faqs: performanceEvFaqs,
    electricAdvantages: canonicalElectricAdvantages,
  },
  'ioniq-9-2026': {
    electricAdvantages: canonicalElectricAdvantages,
  },
  'vision-concepts-2026': {
    faqs: visionConceptFaqs,
    trims: visionConceptTracks,
  },
}

const comparisonContentById: Record<string, Partial<VehicleComparisonContent>> = {
  'elantra-hybrid-2026': {
    mpg: '54 city / 58 hwy',
    horsepower: 139,
    seating: 5,
    cargoVolume: '14.2 cu ft',
    drivetrain: 'FWD',
    interiorVolume: '113.6 cu ft',
    wheelSize: '16 or 17 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'elantra-2026': {
    mpg: '32 city / 41 hwy',
    horsepower: 147,
    seating: 5,
    cargoVolume: '14.2 cu ft',
    drivetrain: 'FWD',
    interiorVolume: '113.6 cu ft',
    wheelSize: '15 to 17 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'sonata-hybrid-2026': {
    mpg: '44 city / 51 hwy',
    horsepower: 192,
    seating: 5,
    cargoVolume: '15.6 cu ft',
    drivetrain: 'FWD',
    interiorVolume: '120.5 cu ft',
    wheelSize: '16 or 17 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'sonata-2026': {
    mpg: '25 city / 36 hwy',
    horsepower: 191,
    seating: 5,
    cargoVolume: '15.6 cu ft',
    drivetrain: 'FWD',
    interiorVolume: '120.5 cu ft',
    wheelSize: '17 or 19 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'tucson-hybrid-2026': {
    mpg: '35 city / 35 hwy',
    horsepower: 231,
    seating: 5,
    cargoVolume: '38.7 cu ft',
    drivetrain: 'HTRAC AWD',
    interiorVolume: '146.7 cu ft',
    wheelSize: '17 to 19 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'tucson-phev-2026': {
    mpg: '35 combined / 32-mile EV range',
    horsepower: 268,
    seating: 5,
    cargoVolume: '31.9 cu ft',
    drivetrain: 'HTRAC AWD',
    interiorVolume: '146.7 cu ft',
    wheelSize: '19 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'ioniq-5-2026': {
    mpg: '245 to 318-mile all-electric range',
    horsepower: 320,
    torque: 'Up to 446 lb-ft AWD / 258 lb-ft RWD',
    electricMotorOutput: 'Up to 239 kW AWD / 168 kW RWD',
    engineDescription: 'single- or dual-motor battery-electric powertrain with 84-kWh battery',
    seating: 5,
    cargoVolume: '27.2 cu ft',
    drivetrain: 'RWD or AWD',
    interiorVolume: '133.7 cu ft',
    wheelSize: '19 or 20 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'ioniq-5-n-2025': {
    mpg: '221-mile all-electric range',
    horsepower: 641,
    torque: 'Up to 568 lb-ft with N Grin Boost',
    electricMotorOutput: 'Up to 478 kW dual-motor system',
    engineDescription: 'high-performance dual-motor battery-electric powertrain with N Grin Boost',
    seating: 5,
    cargoVolume: '27.2 cu ft',
    drivetrain: 'AWD',
    interiorVolume: '133.7 cu ft',
    wheelSize: '21 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'tucson-2026': {
    mpg: '25 city / 33 hwy',
    horsepower: 187,
    seating: 5,
    cargoVolume: '38.7 cu ft',
    drivetrain: 'FWD or HTRAC AWD',
    interiorVolume: '146.7 cu ft',
    wheelSize: '17 to 19 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'santa-fe-hybrid-2026': {
    mpg: '36 city / 35 hwy',
    horsepower: 231,
    torque: '271 lb-ft',
    electricMotorOutput: '47.7-kW electric motor',
    seating: 6,
    cargoVolume: '40.5 cu ft',
    drivetrain: 'FWD or HTRAC AWD',
    towingCapacity: 'Up to 4,000 lbs with available HTRAC AWD',
    engineDescription: 'a 1.6L turbocharged GDI 4-cylinder hybrid powertrain',
    performanceFeatures: ['a 6-speed automatic transmission', 'Drive Mode Select', 'regenerative braking paddle controls'],
    interiorVolume: '152.0 cu ft',
    wheelSize: '18 to 21 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'santa-fe-2026': {
    mpg: '20 city / 29 hwy',
    horsepower: 277,
    torque: '311 lb-ft',
    seating: 6,
    cargoVolume: '40.5 cu ft',
    drivetrain: 'FWD or HTRAC AWD',
    towingCapacity: 'Up to 4,500 lbs',
    engineDescription: 'a 2.5L turbocharged inline-4 engine',
    performanceFeatures: ['an 8-speed dual-clutch automatic transmission', 'Drive Mode Select', 'available HTRAC All Wheel Drive'],
    interiorVolume: '152.0 cu ft',
    wheelSize: '18 to 21 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'ioniq-6-2025': {
    mpg: '240 to 342-mile all-electric range',
    horsepower: 320,
    seating: 5,
    cargoVolume: '11.2 cu ft',
    drivetrain: 'RWD or AWD',
    interiorVolume: '103.0 cu ft',
    wheelSize: '18 or 20 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'palisade-2026': {
    mpg: '19 city / 26 hwy',
    horsepower: 287,
    seating: 7,
    cargoVolume: '21.1 cu ft',
    drivetrain: 'FWD or HTRAC AWD',
    interiorVolume: '155.3 cu ft',
    wheelSize: '18 to 21 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'palisade-hybrid-2026': {
    mpg: '34 mpg combined est.',
    horsepower: 329,
    seating: 7,
    cargoVolume: '21.1 cu ft',
    drivetrain: 'FWD or HTRAC AWD',
    interiorVolume: '155.3 cu ft',
    wheelSize: '19 to 21 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'ioniq-9-2026': {
    mpg: '300-plus-mile all-electric range',
    horsepower: 422,
    seating: 6,
    cargoVolume: '21.9 cu ft',
    drivetrain: 'RWD or AWD',
    interiorVolume: '163.0 cu ft',
    wheelSize: '19 to 21 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'venue-2026': {
    mpg: '29 city / 32 hwy',
    horsepower: 121,
    seating: 5,
    cargoVolume: '18.7 cu ft',
    drivetrain: 'FWD',
    interiorVolume: '110.6 cu ft',
    wheelSize: '15 to 17 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'kona-2026': {
    mpg: '29 city / 34 hwy',
    horsepower: 147,
    seating: 5,
    cargoVolume: '25.5 cu ft',
    drivetrain: 'FWD or AWD',
    interiorVolume: '128.9 cu ft',
    wheelSize: '17 to 19 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'santa-cruz-2026': {
    mpg: '22 city / 30 hwy',
    horsepower: 191,
    seating: 5,
    cargoVolume: '27 cu ft bed volume',
    drivetrain: 'FWD or HTRAC AWD',
    interiorVolume: '101.8 cu ft',
    wheelSize: '18 or 20 in.',
    wirelessCharging: true,
    androidAutoCarPlay: 'Wireless Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
  'elantra-n-2026': {
    mpg: '21 city / 29 hwy',
    horsepower: 276,
    seating: 5,
    cargoVolume: '14.2 cu ft',
    drivetrain: 'FWD',
    interiorVolume: '99.4 cu ft',
    wheelSize: '19 in.',
    wirelessCharging: false,
    androidAutoCarPlay: 'Apple CarPlay & Android Auto',
    bluelinkStatus: 'Bluelink+',
    blindSpotCollisionWarning: true,
  },
}

const baseVehicles: Vehicle[] = [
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

export const vehicles: Vehicle[] = baseVehicles.map((vehicle) => ({
  ...vehicle,
  ...comparisonContentById[vehicle.id],
  ...vehicleDetailContentById[vehicle.id],
  ...supplementalVehicleDetailContentById[vehicle.id],
}))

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
