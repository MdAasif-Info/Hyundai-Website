import type { Page } from 'playwright'
import type { ScraperSession } from '../browser.ts'
import { scraperConfig } from '../config.ts'
import { createLogger } from '../logger.ts'
import type { FuelType, ScrapedTrim, ScrapedVehicle } from '../types.ts'
import { mergeSiteTrims, scrapeModelPage } from './modelPage.ts'
import { buildSafetyLibrary, featuresFromSafetyTable, parseSmartSenseCards, type SafetyTableRow } from './smartSense.ts'

const log = createLogger('extract.vehicles')

// ---- Shapes of the site's JSON (only the fields we use) -------------------

type ApiModel = {
  modelYear: string
  modelName: string
  bodyStyle?: string
  price?: string
  pathToVLP: string
  vehicleImage?: string
  tagline?: string
}

type ApiPowertrain = {
  price?: string | null
  powertrainName?: string | null
  driveTrain?: string | null
  mpgText?: string | null
  horsePower?: string | null
  torque?: string | null
  noOfSeats?: string | null
  range?: string | null
}

type ApiTrim = {
  trimName?: string
  wheelSize?: string | null
  powerTrain?: ApiPowertrain[]
}

type ApiModelOptions = {
  modelName?: string
  vehicleFuelType?: string | null
  isElectric?: boolean | string | null
  trim?: ApiTrim[]
}

export type AttemptLog = { url: string; ok: boolean; error?: string }

export type VehicleScrapeResult = {
  vehicles: ScrapedVehicle[]
  /** IDs that exist on the site but could not be fully scraped. Never deactivate these. */
  protectedIds: string[]
  /**
   * Whether each set was fully read. Deactivation only runs for complete scopes,
   * so a failed source can never mark its rows inactive.
   */
  complete: { production: boolean; upcoming: boolean }
  attempts: AttemptLog[]
}

// ---- Helpers --------------------------------------------------------------

const toNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^0-9.]/g, ''))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

const absoluteUrl = (value: string | undefined | null) => {
  if (!value) return undefined
  if (value.startsWith('//')) return `https:${value}`
  if (value.startsWith('/')) return `${scraperConfig.baseUrl}${value}`
  return value
}

/** "/content/hyundai/com/us/en/vehicles/tucson" -> "tucson" */
export const slugFromPath = (path: string) => path.replace(/\/+$/, '').split('/').pop() ?? path

/** "/content/hyundai/com/us/en/vehicles/tucson" -> public page URL */
export const publicUrlFromPath = (path: string) => `${scraperConfig.baseUrl}${path.replace(/^\/content\/hyundai\/com/, '')}`

export const vehicleIdFor = (slug: string, year: number) => scraperConfig.vehicleIdOverrides[slug] ?? `${slug}-${year}`

export const detectFuelType = (modelName: string, apiFuelType?: string | null): FuelType => {
  const text = `${modelName} ${apiFuelType ?? ''}`.toLowerCase()
  if (/plug-in|phev/.test(text)) return 'plug-in hybrid'
  if (/hybrid|\bhev\b/.test(text)) return 'hybrid'
  if (/electric|ioniq|\bev\b|\bbev\b/.test(text)) return 'electric'
  return 'gas'
}

const isPerformanceModel = (modelName: string, slug: string) => / N$/i.test(modelName.trim()) || /-n$/.test(slug)

/** Model pages without a leading year ("tucson", not "2025-tucson") are the current lineup. */
export const selectCurrentModels = (models: ApiModel[]) => {
  const bySlug = new Map<string, ApiModel>()
  for (const model of models) {
    const slug = slugFromPath(model.pathToVLP)
    if (/^\d{4}-/.test(slug)) continue
    const existing = bySlug.get(slug)
    if (!existing || Number(model.modelYear) > Number(existing.modelYear)) {
      bySlug.set(slug, model)
    }
  }
  return [...bySlug.entries()].map(([slug, model]) => ({ slug, model }))
}

const unique = <T>(values: T[]) => [...new Set(values)]

/** Turns the byo-options payload into trims and headline specs. */
export const summarizeOptions = (options: ApiModelOptions) => {
  const trims: ScrapedTrim[] = []
  const powertrains: ApiPowertrain[] = []

  for (const trim of options.trim ?? []) {
    const trimPowertrains = trim.powerTrain ?? []
    powertrains.push(...trimPowertrains)
    const prices = trimPowertrains.map((pt) => toNumber(pt.price)).filter((p): p is number => p !== undefined)
    if (!trim.trimName || prices.length === 0) continue

    const first = trimPowertrains[0]
    const drivetrains = unique(trimPowertrains.map((pt) => pt.driveTrain).filter((d): d is string => Boolean(d)))
    const keySpecs = [
      first?.powertrainName?.trim(),
      drivetrains.length ? drivetrains.join(' / ') : undefined,
      first?.mpgText?.trim(),
      toNumber(first?.horsePower) ? `${toNumber(first?.horsePower)} hp` : undefined,
      first?.range ? `${first.range} range` : undefined,
      trim.wheelSize?.trim() ? `${trim.wheelSize.trim()} wheels` : undefined,
    ].filter((s): s is string => Boolean(s))

    trims.push({ name: trim.trimName.trim(), msrp: Math.min(...prices), keySpecs })
  }

  trims.sort((a, b) => a.msrp - b.msrp)
  const horsepowers = powertrains.map((pt) => toNumber(pt.horsePower)).filter((n): n is number => n !== undefined)
  const seats = powertrains.map((pt) => toNumber(pt.noOfSeats)).filter((n): n is number => n !== undefined)
  const drivetrains = unique(powertrains.map((pt) => pt.driveTrain).filter((d): d is string => Boolean(d)))
  const firstWithMpg = powertrains.find((pt) => pt.mpgText)
  const firstWithTorque = powertrains.find((pt) => toNumber(pt.torque))

  return {
    trims,
    horsepower: horsepowers.length ? Math.max(...horsepowers) : undefined,
    seating: seats.length ? Math.max(...seats) : undefined,
    drivetrain: drivetrains.length ? drivetrains.join(' / ') : undefined,
    mpg: firstWithMpg?.mpgText?.trim() || undefined,
    torque: firstWithTorque ? `${toNumber(firstWithTorque.torque)} lb-ft` : undefined,
    wheelSize: options.trim?.[0]?.wheelSize?.trim() || undefined,
    apiFuelType: options.vehicleFuelType ?? undefined,
  }
}

const buildVehicle = (
  slug: string,
  year: number,
  modelName: string,
  bodyStyle: string | undefined,
  basePrice: number | undefined,
  imageUrl: string | undefined,
  tagline: string | undefined,
  options: ReturnType<typeof summarizeOptions> | undefined,
  source: 'api' | 'dom',
): ScrapedVehicle => {
  const trims = options?.trims ?? []
  const msrp = trims[0]?.msrp ?? basePrice ?? 0
  return {
    id: vehicleIdFor(slug, year),
    slug,
    year,
    model: modelName.trim(),
    bodyStyle: bodyStyle === 'Sedans' ? 'Sedans' : 'SUVs',
    fuelType: detectFuelType(modelName, options?.apiFuelType),
    isPerformance: isPerformanceModel(modelName, slug),
    isUpcoming: false,
    msrp,
    shownPrice: trims.length ? trims[trims.length - 1].msrp : msrp,
    sourceUrl: publicUrlFromPath(`/us/en/vehicles/${slug}`),
    imageUrl,
    tagline: tagline?.trim() || undefined,
    trims,
    horsepower: options?.horsepower,
    torque: options?.torque,
    mpg: options?.mpg,
    seating: options?.seating,
    drivetrain: options?.drivetrain,
    wheelSize: options?.wheelSize,
    source,
  }
}

// ---- Model list: API first, DOM fallback ---------------------------------

type ModelSeed = { slug: string; year: number; name: string; bodyStyle?: string; price?: number; image?: string; tagline?: string; vlpPath: string }

const modelListFromApi = async (session: ScraperSession): Promise<ModelSeed[]> => {
  const payload = await session.fetchJson<{ models?: ApiModel[] }>(scraperConfig.api.modelList)
  if (!Array.isArray(payload.models)) {
    throw new Error('Model list API returned no "models" array')
  }
  return selectCurrentModels(payload.models).map(({ slug, model }) => ({
    slug,
    year: Number(model.modelYear),
    name: model.modelName,
    bodyStyle: model.bodyStyle,
    price: toNumber(model.price),
    image: absoluteUrl(model.vehicleImage),
    tagline: model.tagline,
    vlpPath: model.pathToVLP,
  }))
}

/** Parses "2026 ELANTRA Hybrid ⁠ $25,650 Starting MSRP …" from the nav model cards. */
const modelListFromDom = async (page: Page): Promise<ModelSeed[]> => {
  const { selectors } = scraperConfig
  const cards = await page.$$eval(
    selectors.modelCard,
    (nodes, sel) =>
      nodes.map((node) => {
        const link = node.querySelector<HTMLAnchorElement>(sel.modelCardLink)
        return {
          href: link?.href ?? '',
          text: (link?.textContent ?? '').replace(/\s+/g, ' ').trim(),
          msrp: node.querySelector(sel.modelCardMsrp)?.textContent ?? '',
          image: node.querySelector<HTMLImageElement>(sel.modelCardImage)?.getAttribute('src') ?? '',
        }
      }),
    selectors,
  )

  const bySlug = new Map<string, ModelSeed>()
  for (const card of cards) {
    const match = card.text.match(/^(\d{4})\s+(.+?)\s*[\u2060\s]*\$/)
    if (!card.href || !match) continue
    const slug = slugFromPath(new URL(card.href).pathname)
    let name = match[2].replace(/\u2060/g, '').trim()
    if (/-n$/.test(slug) && !/ N$/.test(name)) name = `${name} N`
    bySlug.set(slug, {
      slug,
      year: Number(match[1]),
      name,
      bodyStyle: undefined,
      price: toNumber(card.msrp),
      image: absoluteUrl(card.image),
      vlpPath: `/content/hyundai/com/us/en/vehicles/${slug}`,
    })
  }
  return [...bySlug.values()]
}

// ---- Upcoming launches (DOM only: no API exists) -------------------------

const extractUpcoming = async (page: Page): Promise<ScrapedVehicle[]> => {
  const { selectors } = scraperConfig
  const cards = await page.$$eval(
    selectors.upcomingCard,
    (nodes, sel) =>
      nodes.map((node) => ({
        headline: node.querySelector(sel.upcomingHeadline)?.textContent?.trim() ?? '',
        eyebrow: node.querySelector(sel.upcomingEyebrow)?.textContent?.replace(/\u2060/g, '').trim() ?? '',
        note: node.querySelector(sel.upcomingNote)?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        image: node.querySelector<HTMLImageElement>(sel.upcomingImage)?.getAttribute('src') ?? '',
        href: node.querySelector<HTMLAnchorElement>(sel.upcomingLink)?.href ?? '',
      })),
    selectors,
  )

  const seen = new Set<string>()
  const results: ScrapedVehicle[] = []
  for (const card of cards) {
    if (!card.headline || !card.href) continue
    const slug = slugFromPath(new URL(card.href).pathname)
    if (seen.has(slug)) continue
    seen.add(slug)
    const year = Number((`${slug} ${card.image}`.match(/\b(20\d{2})\b/) ?? [])[1]) || new Date().getFullYear()
    results.push({
      id: `upcoming-${slug}`,
      slug,
      year,
      model: card.headline,
      bodyStyle: 'Future Vehicles',
      fuelType: detectFuelType(`${card.headline} ${slug}`),
      isPerformance: / N$/i.test(card.headline),
      isUpcoming: true,
      msrp: 0,
      shownPrice: 0,
      sourceUrl: card.href,
      imageUrl: absoluteUrl(card.image),
      tagline: [card.eyebrow, card.note].filter(Boolean).join(' - ') || undefined,
      trims: [],
      source: 'dom',
    })
  }
  return results
}

// ---- Entry point ---------------------------------------------------------

export const scrapeVehicles = async (session: ScraperSession): Promise<VehicleScrapeResult> => {
  const attempts: AttemptLog[] = []
  const vehicles: ScrapedVehicle[] = []
  const protectedIds: string[] = []
  const tableOnlySafety: Array<{ vehicle: ScrapedVehicle; table: SafetyTableRow[] }> = []
  const complete = { production: true, upcoming: true }
  let seeds: ModelSeed[] = []
  let source: 'api' | 'dom' = 'api'

  // The vehicles page is needed for upcoming launches, and doubles as the DOM fallback.
  let vehiclesPage: Page | undefined
  try {
    vehiclesPage = await session.openPage(scraperConfig.pages.vehicles, scraperConfig.selectors.modelCard)
    attempts.push({ url: scraperConfig.pages.vehicles, ok: true })
  } catch (error) {
    attempts.push({ url: scraperConfig.pages.vehicles, ok: false, error: String(error) })
    log.error('vehicles page failed', { error })
  }

  try {
    seeds = await modelListFromApi(session)
    attempts.push({ url: scraperConfig.api.modelList, ok: true })
  } catch (error) {
    attempts.push({ url: scraperConfig.api.modelList, ok: false, error: String(error) })
    log.warn('model list API failed, falling back to DOM', { error })
    if (vehiclesPage) {
      try {
        seeds = await modelListFromDom(vehiclesPage)
        source = 'dom'
      } catch (domError) {
        log.error('DOM fallback for model list failed', { error: domError })
      }
    }
    // Without the API we cannot be sure the DOM list is the full lineup.
    complete.production = false
  }

  log.info('model list loaded', { source, models: seeds.length })

  for (const seed of seeds) {
    const url = scraperConfig.api.modelOptions(seed.vlpPath)
    let vehicle: ScrapedVehicle
    try {
      const options = await session.fetchJson<ApiModelOptions>(url)
      vehicle = buildVehicle(seed.slug, seed.year, seed.name, seed.bodyStyle, seed.price, seed.image, seed.tagline, summarizeOptions(options), source)
      attempts.push({ url, ok: true })
    } catch (error) {
      // Keep the existing DB row untouched rather than writing a half-filled record.
      attempts.push({ url, ok: false, error: String(error) })
      protectedIds.push(vehicleIdFor(seed.slug, seed.year))
      log.warn('model options failed; row left unchanged', { slug: seed.slug, error })
      continue
    }

    // Model page: hero video + the site's own trim copy. If the page cannot be loaded the
    // row is left unchanged (rather than dropping its video/trim copy for a day).
    const pageUrl = scraperConfig.pages.model(seed.slug)
    try {
      const content = await scrapeModelPage(session, seed.slug)
      vehicle.trims = mergeSiteTrims(vehicle.trims, content.siteTrims, vehicle.fuelType)
      vehicle.heroVideoUrl = content.heroVideoUrl
      vehicle.heroPosterUrl = content.heroPosterUrl
      vehicle.heroImageUrl = content.heroImageUrl
      const cardFeatures = parseSmartSenseCards(content.smartSenseCards, content.safetyTable, vehicle.model, vehicle.trims.length)
      vehicle.safetyFeatures = cardFeatures.length > 0 ? cardFeatures : undefined
      if (cardFeatures.length === 0 && content.safetyTable.length > 0) {
        tableOnlySafety.push({ vehicle, table: content.safetyTable })
      }
      attempts.push({ url: pageUrl, ok: true })
      vehicles.push(vehicle)
    } catch (error) {
      attempts.push({ url: pageUrl, ok: false, error: String(error) })
      protectedIds.push(vehicle.id)
      log.warn('model page failed; row left unchanged', { slug: seed.slug, error })
    }
  }

  // Pages with only the SmartSense specs table: build features from it, borrowing
  // descriptions and images from the carousels of the other models read above.
  if (tableOnlySafety.length > 0) {
    const library = buildSafetyLibrary(vehicles.map((entry) => entry.safetyFeatures ?? []))
    for (const { vehicle, table } of tableOnlySafety) {
      const features = featuresFromSafetyTable(table, vehicle.model, library)
      vehicle.safetyFeatures = features.length > 0 ? features : undefined
      log.info('safety features built from specs table', { id: vehicle.id, features: features.length })
    }
  }

  if (vehiclesPage) {
    try {
      const upcoming = await extractUpcoming(vehiclesPage)
      vehicles.push(...upcoming)
      log.info('upcoming launches extracted', { count: upcoming.length })
    } catch (error) {
      log.warn('upcoming launches extraction failed', { error })
      complete.upcoming = false
    }
    await vehiclesPage.close().catch(() => undefined)
  } else {
    // Upcoming cards are unknown this run; do not deactivate existing ones.
    complete.upcoming = false
  }

  return { vehicles, protectedIds, complete, attempts }
}
