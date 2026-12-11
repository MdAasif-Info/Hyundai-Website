import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import pgvector from 'pgvector/pg'
import { scraperConfig } from './config.ts'
import { createLogger } from './logger.ts'
import type { ExistingRow } from './plan.ts'
import { withRetry } from './retry.ts'
import type { HeroSlideRecord, OfferRecord, RunSummary, VehicleRecord } from './types.ts'

const log = createLogger('db')
const sqlDir = resolve(dirname(fileURLToPath(import.meta.url)), '../server/sql')

export type Db = pg.Pool

/** Uses the pooled Neon connection string from DATABASE_URL. */
export const createPool = (databaseUrl: string): Db => {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 3,
    connectionTimeoutMillis: 20_000,
    idleTimeoutMillis: 10_000,
  })
  // Neon closes idle connections server-side; log instead of crashing the process.
  pool.on('error', (error) => log.warn('idle client error', { error }))
  return pool
}

/** Neon computes may be suspended; the first connection can take several seconds or fail. */
export const waitForDatabase = async (pool: Db) =>
  withRetry(
    async () => {
      const client = await pool.connect()
      try {
        await client.query('select 1')
      } finally {
        client.release()
      }
    },
    {
      attempts: scraperConfig.db.connectAttempts,
      baseDelayMs: scraperConfig.db.connectBaseDelayMs,
      maxDelayMs: 30_000,
      onRetry: ({ attempt, delayMs, error }) => log.warn('database not ready, retrying', { attempt, delayMs, error }),
    },
  )

/** Applies the base schema and the scraper migration. Both files are idempotent. */
export const migrate = async (pool: Db, embeddingDimensions: number) => {
  for (const file of ['schema.sql', '002_scraper_sync.sql']) {
    const sql = (await readFile(resolve(sqlDir, file), 'utf8')).replaceAll('__EMBEDDING_DIMENSIONS__', String(embeddingDimensions))
    await pool.query(sql)
  }
}

/** Dimension of the existing embedding column, so we never write mismatched vectors. */
export const readEmbeddingDimensions = async (pool: Db, table: 'vehicle_catalog' | 'vehicle_offers') => {
  const result = await pool.query<{ dims: number }>(
    `select atttypmod as dims from pg_attribute where attrelid = $1::regclass and attname = 'embedding'`,
    [table],
  )
  return result.rows[0]?.dims ?? null
}

type SyncedTable = 'vehicle_catalog' | 'vehicle_offers' | 'hero_slides'

const loadExisting = async (pool: Db, table: SyncedTable, extra = '') => {
  const result = await pool.query<{ id: string; content_hash: string | null; is_active: boolean } & Record<string, unknown>>(
    `select id, content_hash, is_active${extra} from ${table}`,
  )
  return result.rows
}

export const loadExistingVehicles = async (pool: Db) =>
  new Map<string, ExistingRow>(
    (await loadExisting(pool, 'vehicle_catalog')).map((row) => [row.id, { contentHash: row.content_hash, isActive: row.is_active }]),
  )

export const loadExistingOffers = async (pool: Db) => {
  const rows = await loadExisting(pool, 'vehicle_offers', ', region')
  return {
    existing: new Map<string, ExistingRow>(rows.map((row) => [row.id, { contentHash: row.content_hash, isActive: row.is_active }])),
    regionById: new Map(rows.map((row) => [row.id, String(row.region)])),
  }
}

export const loadExistingHeroSlides = async (pool: Db) =>
  new Map<string, ExistingRow>(
    (await loadExisting(pool, 'hero_slides')).map((row) => [row.id, { contentHash: row.content_hash, isActive: row.is_active }]),
  )

/** Runs `work` inside BEGIN/COMMIT, rolling back on any error. */
const inTransaction = async <T>(pool: Db, work: (client: pg.PoolClient) => Promise<T>) => {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await work(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

const chunk = <T>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size))

const json = (value: unknown) => JSON.stringify(value ?? null)

const upsertVehicleSql = `
  insert into vehicle_catalog (
    id, year, model, category, powertrain, msrp, shown_price, href, blurb, color,
    awards, faqs, safety_features, hybrid_advantages, electric_advantages, trims,
    source_image_url, search_document, embedding, raw_payload,
    content_hash, is_active, last_updated, last_seen_at, source_url, updated_at
  ) values (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
    $11::jsonb, $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb,
    $17, $18, $19, $20::jsonb,
    $21, true, now(), now(), $22, now()
  )
  on conflict (id) do update set
    year = excluded.year, model = excluded.model, category = excluded.category,
    powertrain = excluded.powertrain, msrp = excluded.msrp, shown_price = excluded.shown_price,
    href = excluded.href, blurb = excluded.blurb, color = excluded.color,
    awards = excluded.awards, faqs = excluded.faqs, safety_features = excluded.safety_features,
    hybrid_advantages = excluded.hybrid_advantages, electric_advantages = excluded.electric_advantages,
    trims = excluded.trims, source_image_url = excluded.source_image_url,
    search_document = excluded.search_document, embedding = excluded.embedding,
    raw_payload = excluded.raw_payload, content_hash = excluded.content_hash,
    is_active = true, last_updated = now(), last_seen_at = now(),
    source_url = excluded.source_url, updated_at = now()
`

const upsertOfferSql = `
  insert into vehicle_offers (
    id, vehicle_id, region, model, model_year, variant, offer_type, title, details,
    amount, apr, term_months, monthly_payment, due_at_signing, valid_from, valid_to,
    image_url, source_url, search_document, embedding, content_hash, raw_payload,
    is_active, last_updated, last_seen_at
  ) values (
    $1, $2, $3, $4, $5, $6, $7, $8, $9,
    $10, $11, $12, $13, $14, $15, $16,
    $17, $18, $19, $20, $21, $22::jsonb,
    true, now(), now()
  )
  on conflict (id) do update set
    vehicle_id = excluded.vehicle_id, region = excluded.region, model = excluded.model,
    model_year = excluded.model_year, variant = excluded.variant, offer_type = excluded.offer_type,
    title = excluded.title, details = excluded.details, amount = excluded.amount, apr = excluded.apr,
    term_months = excluded.term_months, monthly_payment = excluded.monthly_payment,
    due_at_signing = excluded.due_at_signing, valid_from = excluded.valid_from, valid_to = excluded.valid_to,
    image_url = excluded.image_url, source_url = excluded.source_url,
    search_document = excluded.search_document, embedding = excluded.embedding,
    content_hash = excluded.content_hash, raw_payload = excluded.raw_payload,
    is_active = true, last_updated = now(), last_seen_at = now()
`

export type EmbeddedVehicle = VehicleRecord & { embedding: number[] }
export type EmbeddedOffer = OfferRecord & { embedding: number[] }

/**
 * Hero slides are few and their order matters, so the whole set is written in one
 * transaction: changed rows are upserted and every current slide gets its position.
 */
export const syncHeroSlides = async (pool: Db, changed: HeroSlideRecord[], all: HeroSlideRecord[]) => {
  await inTransaction(pool, async (client) => {
    for (const slide of changed) {
      await client.query(
        `
          insert into hero_slides (
            id, position, variant, eyebrow, headline, subhead, body, offers, cta_label, cta_href,
            desktop_image_url, mobile_image_url, legal, source_url, content_hash, is_active, last_updated, last_seen_at
          ) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, true, now(), now())
          on conflict (id) do update set
            position = excluded.position, variant = excluded.variant, eyebrow = excluded.eyebrow,
            headline = excluded.headline, subhead = excluded.subhead, body = excluded.body, offers = excluded.offers,
            cta_label = excluded.cta_label, cta_href = excluded.cta_href, desktop_image_url = excluded.desktop_image_url,
            mobile_image_url = excluded.mobile_image_url, legal = excluded.legal, source_url = excluded.source_url,
            content_hash = excluded.content_hash, is_active = true, last_updated = now(), last_seen_at = now()
        `,
        [
          slide.id, slide.position, slide.variant, slide.eyebrow, slide.headline, slide.subhead, slide.body,
          json(slide.offers), slide.ctaLabel, slide.ctaHref, slide.desktopImageUrl, slide.mobileImageUrl,
          slide.legal, slide.sourceUrl, slide.contentHash,
        ],
      )
    }
    // Position is part of the hash, so unchanged rows already have the right position.
    await client.query(`update hero_slides set last_seen_at = now() where id = any($1::text[])`, [all.map((slide) => slide.id)])
  })
}

/** One transaction per batch: a failure rolls back only that batch. */
export const upsertVehicles = async (pool: Db, records: EmbeddedVehicle[]) => {
  for (const batch of chunk(records, scraperConfig.db.upsertBatchSize)) {
    await inTransaction(pool, async (client) => {
      for (const { vehicle, embedding, searchDocument, contentHash, sourceUrl } of batch) {
        await client.query(upsertVehicleSql, [
          vehicle.id, vehicle.year, vehicle.model, vehicle.category, vehicle.powertrain,
          vehicle.msrp, vehicle.shownPrice, vehicle.href, vehicle.blurb, vehicle.color,
          json(vehicle.awards), json(vehicle.faqs), json(vehicle.safetyFeatures),
          json(vehicle.hybridAdvantages), json(vehicle.electricAdvantages), json(vehicle.trims),
          vehicle.sourceImageUrl ?? null, searchDocument, pgvector.toSql(embedding), json(vehicle),
          contentHash, sourceUrl,
        ])
      }
    })
    log.info('vehicle batch committed', { rows: batch.length })
  }
}

export const upsertOffers = async (pool: Db, records: EmbeddedOffer[]) => {
  for (const batch of chunk(records, scraperConfig.db.upsertBatchSize)) {
    await inTransaction(pool, async (client) => {
      for (const offer of batch) {
        await client.query(upsertOfferSql, [
          offer.id, offer.vehicleId, offer.region, offer.model, offer.modelYear, offer.variant,
          offer.offerType, offer.title, offer.details, offer.amount, offer.apr, offer.termMonths,
          offer.monthlyPayment, offer.dueAtSigning, offer.validFrom, offer.validTo,
          offer.imageUrl, offer.sourceUrl, offer.searchDocument, pgvector.toSql(offer.embedding),
          offer.contentHash, json({ ...offer, embedding: undefined, searchDocument: undefined }),
        ])
      }
    })
    log.info('offer batch committed', { rows: batch.length })
  }
}

/** Sets is_active for the given ids in a single transaction. */
export const setActive = async (pool: Db, table: SyncedTable, ids: string[], active: boolean) => {
  if (ids.length === 0) return 0
  return inTransaction(pool, async (client) => {
    const seen = active ? ', last_seen_at = now()' : ''
    const result = await client.query(
      `update ${table} set is_active = $2, last_updated = now()${seen} where id = any($1::text[]) and is_active <> $2`,
      [ids, active],
    )
    return result.rowCount ?? 0
  })
}

export const recordRun = async (pool: Db, summary: RunSummary) => {
  try {
    await pool.query(`insert into scrape_runs (started_at, status, summary) values ($1, $2, $3::jsonb)`, [
      summary.startedAt,
      summary.status,
      JSON.stringify(summary),
    ])
  } catch (error) {
    log.warn('could not record scrape run', { error })
  }
}
