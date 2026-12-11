import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getConfig } from '../server/config.ts'
import { embeddingKey } from '../server/embeddings.ts'
import { launchSession, type ScraperSession } from './browser.ts'
import { scraperConfig } from './config.ts'
import {
  createPool,
  loadExistingHeroSlides,
  loadExistingOffers,
  loadExistingVehicles,
  migrate,
  readEmbeddingDimensions,
  recordRun,
  setActive,
  syncHeroSlides,
  upsertOffers,
  upsertVehicles,
  waitForDatabase,
  type Db,
} from './db.ts'
import { embedAll } from './embed.ts'
import { scrapeHeroSlides, type HeroScrapeResult } from './extractors/hero.ts'
import { normalizeModelName, scrapeOffers, type OfferScrapeResult } from './extractors/offers.ts'
import { scrapeVehicles, type AttemptLog, type VehicleScrapeResult } from './extractors/vehicles.ts'
import { createLogger } from './logger.ts'
import { planSync, type SyncPlan } from './plan.ts'
import { buildHeroSlideRecord, buildOfferRecord, buildVehicleRecord } from './records.ts'
import { emptyCounts, type HeroSlideRecord, type OfferRecord, type RunSummary, type SyncCounts, type VehicleRecord } from './types.ts'
import {
  checkDeactivationGate,
  checkScrapeGate,
  checkShrinkGate,
  partitionValid,
  validateHeroSlide,
  validateOffer,
  validateVehicle,
} from './validate.ts'

const log = createLogger('run')

/** Thrown when a safety check fails: nothing has been written when this is raised. */
class AbortRun extends Error {}

const applyPlanCounts = (counts: SyncCounts, plan: SyncPlan<unknown>) => {
  counts.added = plan.insert.length
  counts.updated = plan.update.length + plan.reactivate.length
  counts.unchanged = plan.unchanged.length
  counts.deactivated = plan.deactivate.length
}

const writeSummary = async (summary: RunSummary) => {
  await mkdir(scraperConfig.artifactsDir, { recursive: true })
  await writeFile(join(scraperConfig.artifactsDir, 'summary.json'), JSON.stringify(summary, null, 2))

  // Shows a table on the GitHub Actions run page.
  if (process.env.GITHUB_STEP_SUMMARY) {
    const row = (name: string, c: SyncCounts) =>
      `| ${name} | ${c.scanned} | ${c.added} | ${c.updated} | ${c.unchanged} | ${c.deactivated} | ${c.failed} |`
    const lines = [
      `### Hyundai scrape: ${summary.status}${summary.dryRun ? ' (dry run)' : ''}`,
      summary.abortReason ? `\n**Reason:** ${summary.abortReason}\n` : '',
      `Pages scraped: ${summary.pagesScraped}, failed: ${summary.pagesFailed}, embeddings created: ${summary.embeddingsCreated}`,
      '',
      '| | scanned | added | updated | unchanged | deactivated | failed |',
      '|---|---|---|---|---|---|---|',
      row('Vehicles', summary.vehicles),
      row('Offers', summary.offers),
      row('Hero slides', summary.heroSlides),
    ]
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`)
  }
}

export const main = async (args: string[]): Promise<number> => {
  const dryRun = args.includes('--dry-run')
  const startedAt = new Date()
  const appConfig = getConfig()
  const key = embeddingKey()
  const summary: RunSummary = {
    startedAt: startedAt.toISOString(),
    dryRun,
    status: 'failed',
    pagesScraped: 0,
    pagesFailed: 0,
    failedPages: [],
    vehicles: emptyCounts(),
    offers: emptyCounts(),
    heroSlides: emptyCounts(),
    embeddingsCreated: 0,
  }

  let session: ScraperSession | undefined
  let pool: Db | undefined

  try {
    if (!process.env.DATABASE_URL) {
      throw new AbortRun('DATABASE_URL is not set')
    }
    log.info('run started', { dryRun, embeddingKey: key, offersZips: scraperConfig.offersZips })

    // ---- 1. Scrape --------------------------------------------------------
    let vehicleResult: VehicleScrapeResult
    let offerResult: OfferScrapeResult
    let heroResult: HeroScrapeResult
    session = await launchSession()
    try {
      vehicleResult = await scrapeVehicles(session)
      const idByModelName = new Map(
        vehicleResult.vehicles.filter((v) => !v.isUpcoming).map((v) => [normalizeModelName(v.model), v.id]),
      )
      offerResult = await scrapeOffers(session, (name) => idByModelName.get(normalizeModelName(name)) ?? null)
      heroResult = await scrapeHeroSlides(session)
    } finally {
      await session.close()
      session = undefined
    }

    const attempts: AttemptLog[] = [...vehicleResult.attempts, ...offerResult.attempts, ...heroResult.attempts]
    summary.pagesScraped = attempts.filter((a) => a.ok).length
    summary.pagesFailed = attempts.filter((a) => !a.ok).length
    summary.failedPages = attempts.filter((a) => !a.ok).map((a) => ({ url: a.url, error: a.error ?? '' }))

    // ---- 2. Validate (before touching the database) -----------------------
    const vehicleRecords = vehicleResult.vehicles.map((vehicle) => buildVehicleRecord(vehicle, key))
    const vehicles = partitionValid(vehicleRecords, validateVehicle)
    summary.vehicles.scanned = vehicleRecords.length
    summary.vehicles.failed = vehicles.issues.length + vehicleResult.protectedIds.length
    for (const issue of vehicles.issues) log.warn('invalid vehicle skipped', issue)

    const modelRequests = vehicleResult.attempts.filter((a) => a.url.includes('byo-options')).length
    const gate = checkScrapeGate({
      productionVehicles: vehicles.valid.filter((r) => r.vehicle.category !== 'Future Vehicles').length,
      invalidVehicles: vehicles.issues.length,
      totalVehicles: vehicleRecords.length,
      modelRequests,
      failedModelRequests: vehicleResult.protectedIds.length,
    })
    if (gate) throw new AbortRun(gate)

    // ---- 3. Load current DB state -----------------------------------------
    pool = createPool(process.env.DATABASE_URL)
    await waitForDatabase(pool)
    await migrate(pool, appConfig.embeddingDimensions)
    for (const table of ['vehicle_catalog', 'vehicle_offers'] as const) {
      const dims = await readEmbeddingDimensions(pool, table)
      if (dims !== appConfig.embeddingDimensions) {
        throw new AbortRun(`${table}.embedding is vector(${dims}) but EMBEDDING_DIMENSIONS=${appConfig.embeddingDimensions}`)
      }
    }

    const existingVehicles = await loadExistingVehicles(pool)
    const { existing: existingOffers, regionById } = await loadExistingOffers(pool)

    // Offers may only reference vehicles that exist after this run (FK on vehicle_id).
    const knownVehicleIds = new Set([...existingVehicles.keys(), ...vehicles.valid.map((r) => r.id)])
    const offerRecords: OfferRecord[] = offerResult.offers.map((offer) =>
      buildOfferRecord({ ...offer, vehicleId: offer.vehicleId && knownVehicleIds.has(offer.vehicleId) ? offer.vehicleId : null }, key),
    )
    const offers = partitionValid(offerRecords, validateOffer)
    summary.offers.scanned = offerRecords.length
    summary.offers.failed = offers.issues.length
    for (const issue of offers.issues) log.warn('invalid offer skipped', issue)

    // ---- 4. Plan changes ---------------------------------------------------
    const manual = new Set(scraperConfig.manualVehicleIds)
    const vehiclePlan = planSync<VehicleRecord>(vehicles.valid, existingVehicles, {
      canDeactivate: (id) =>
        !manual.has(id) && (id.startsWith('upcoming-') ? vehicleResult.complete.upcoming : vehicleResult.complete.production),
      // Seen on the site but not usable this run: keep the current row as-is.
      protectedIds: [...vehicleResult.protectedIds, ...vehicles.issues.map((issue) => issue.id)],
    })

    const completeRegions = new Set(offerResult.completeRegions)
    const offerPlan = planSync<OfferRecord>(offers.valid, existingOffers, {
      canDeactivate: (id) => completeRegions.has(regionById.get(id) ?? ''),
      protectedIds: offers.issues.map((issue) => issue.id),
    })

    applyPlanCounts(summary.vehicles, vehiclePlan)
    applyPlanCounts(summary.offers, offerPlan)

    // Hero slides: only replace the set when the homepage was read completely.
    const heroRecords: HeroSlideRecord[] = heroResult.slides.map(buildHeroSlideRecord)
    const heroSlides = partitionValid(heroRecords, validateHeroSlide)
    for (const issue of heroSlides.issues) log.warn('invalid hero slide skipped', issue)
    const heroComplete = heroResult.complete && heroSlides.valid.length >= scraperConfig.safety.minHeroSlides
    const heroPlan = planSync<HeroSlideRecord>(heroComplete ? heroSlides.valid : [], await loadExistingHeroSlides(pool), {
      canDeactivate: () => heroComplete,
    })
    summary.heroSlides.scanned = heroRecords.length
    summary.heroSlides.failed = heroSlides.issues.length
    applyPlanCounts(summary.heroSlides, heroPlan)
    if (!heroComplete) log.warn('hero slides not refreshed this run; existing slides kept')

    log.info('change plan', { vehicles: summary.vehicles, offers: summary.offers, heroSlides: summary.heroSlides })

    const activeVehicles = [...existingVehicles].filter(([id, row]) => row.isActive && !manual.has(id)).length
    const vehicleDropGate = checkDeactivationGate('vehicles', activeVehicles, vehiclePlan.deactivate.length, scraperConfig.safety.maxVehicleDropRatio)
    if (vehicleDropGate) throw new AbortRun(vehicleDropGate)

    if (completeRegions.size === 0) {
      log.error('no offer region was scraped successfully; offers left unchanged')
    } else {
      const activeOffers = [...existingOffers].filter(([id, row]) => row.isActive && completeRegions.has(regionById.get(id) ?? '')).length
      const offerGate = checkShrinkGate('offers', activeOffers, offers.valid.length, scraperConfig.safety.minOffers, scraperConfig.safety.maxOfferDropRatio)
      if (offerGate) throw new AbortRun(offerGate)
    }

    if (dryRun) {
      log.info('dry run: skipping embeddings and writes', {
        vehiclesToEmbed: vehiclePlan.insert.length + vehiclePlan.update.length,
        offersToEmbed: offerPlan.insert.length + offerPlan.update.length,
        deactivateVehicles: vehiclePlan.deactivate,
      })
    } else {
      // ---- 5. Embed new/changed rows only (all before any write) ----------
      const embeddedVehicles = await embedAll([...vehiclePlan.insert, ...vehiclePlan.update])
      const embeddedOffers = await embedAll([...offerPlan.insert, ...offerPlan.update])
      summary.embeddingsCreated = embeddedVehicles.length + embeddedOffers.length

      // ---- 6. Write: vehicles first (offers reference them) ---------------
      await upsertVehicles(pool, embeddedVehicles)
      await setActive(pool, 'vehicle_catalog', vehiclePlan.reactivate.map((r) => r.id), true)
      await upsertOffers(pool, embeddedOffers)
      await setActive(pool, 'vehicle_offers', offerPlan.reactivate.map((r) => r.id), true)
      summary.vehicles.deactivated = await setActive(pool, 'vehicle_catalog', vehiclePlan.deactivate, false)
      summary.offers.deactivated = await setActive(pool, 'vehicle_offers', offerPlan.deactivate, false)

      if (heroComplete) {
        await syncHeroSlides(pool, [...heroPlan.insert, ...heroPlan.update], heroSlides.valid)
        await setActive(pool, 'hero_slides', heroPlan.reactivate.map((r) => r.id), true)
        summary.heroSlides.deactivated = await setActive(pool, 'hero_slides', heroPlan.deactivate, false)
      }
    }

    // Individual page failures are tolerated, but still fail the job so someone looks at them.
    summary.status = summary.pagesFailed > 0 ? 'failed' : 'success'
  } catch (error) {
    if (error instanceof AbortRun) {
      summary.status = 'aborted'
      summary.abortReason = error.message
      log.error('run aborted before any data was written', { reason: error.message })
    } else {
      summary.status = 'failed'
      summary.abortReason = error instanceof Error ? error.message : String(error)
      log.error('run failed', { error })
    }
  } finally {
    await session?.close()
    const finishedAt = new Date()
    summary.finishedAt = finishedAt.toISOString()
    summary.durationMs = finishedAt.getTime() - startedAt.getTime()
    if (pool) {
      if (!dryRun) await recordRun(pool, summary)
      await pool.end().catch(() => undefined)
    }
    await writeSummary(summary).catch((error) => log.warn('could not write summary file', { error }))
    log.info('summary', summary as unknown as Record<string, unknown>)
  }

  return summary.status === 'success' ? 0 : 1
}
