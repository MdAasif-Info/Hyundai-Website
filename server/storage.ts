import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool } from 'pg'
import { vehicles, type Vehicle } from '../src/data/hyundaiData.ts'
import type { FilterState } from '../shared/agent.js'
import { getConfig } from './config.js'
import { createEmbedding, vectorLiteral } from './embeddings.js'

export type SearchResult = Vehicle & {
  score: number
  searchDocument: string
}

type VehicleRow = {
  id: string
  year: number
  model: string
  category: Vehicle['category']
  powertrain: string
  msrp: number
  shown_price: number
  href: string
  blurb: string
  color: string
  awards: Vehicle['awards'] | null
  faqs: Vehicle['faqs'] | null
  safety_features: Vehicle['safetyFeatures'] | null
  hybrid_advantages: Vehicle['hybridAdvantages'] | null
  electric_advantages: Vehicle['electricAdvantages'] | null
  trims: Vehicle['trims'] | null
  source_image_url: string | null
  score: number
  search_document: string
}

type SqlQueryParts = {
  text: string
  values: Array<string | number | string[]>
}

const config = getConfig()
const pool = new Pool({ connectionString: config.databaseUrl })

const currentDirectory = dirname(fileURLToPath(import.meta.url))
const schemaPath = resolve(currentDirectory, './sql/schema.sql')

const buildSearchDocument = (vehicle: Vehicle) =>
  [
    `${vehicle.year} ${vehicle.model}`,
    vehicle.category,
    vehicle.powertrain,
    vehicle.blurb,
    vehicle.msrp > 0 ? `starting MSRP ${vehicle.msrp}` : '',
    vehicle.shownPrice > 0 ? `shown price ${vehicle.shownPrice}` : '',
  ]
    .filter(Boolean)
    .join(' ')

const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ')

const tokenize = (value: string) =>
  normalize(value)
    .split(/\s+/)
    .filter(Boolean)

const stopWords = new Set(['a', 'an', 'the', 'me', 'with', 'for', 'to', 'of', 'and', 'can', 'you', 'provide', 'list'])

const localSearchVehicles = (query: string, limit = 4): SearchResult[] => {
  const tokens = tokenize(query)

  return vehicles
    .map((vehicle) => {
      const document = normalize(buildSearchDocument(vehicle))
      let score = 0

      for (const token of tokens) {
        if (token.length < 2 || stopWords.has(token)) {
          continue
        }

        if (document.includes(token)) {
          score += document.startsWith(token) ? 5 : 3
        }
      }

      if (/suv|suvs|crossover|utility/i.test(query) && vehicle.collections.includes('SUVs')) {
        score += 5
      }

      if (/sedan|sedans/i.test(query) && vehicle.collections.includes('Sedans')) {
        score += 5
      }

      if (/hybrid|plug in|plugin|phev/i.test(query) && /hybrid|plug-in/i.test(vehicle.powertrain.toLowerCase())) {
        score += 4
      }

      if (/electric|ev/i.test(query) && /electric/i.test(vehicle.powertrain.toLowerCase())) {
        score += 4
      }

      return {
        ...vehicle,
        score,
        searchDocument: buildSearchDocument(vehicle),
      }
    })
    .filter((vehicle) => vehicle.score > 0)
    .sort((left, right) => right.score - left.score || left.msrp - right.msrp)
    .slice(0, limit)
}

const localFilterVehicles = (filters: FilterState, limit = 24): SearchResult[] =>
  vehicles
    .filter((vehicle) => {
      if (filters.body_style && !vehicle.collections.includes(filters.body_style as (typeof vehicle.collections)[number])) {
        return false
      }

      if (filters.fuel && !vehicle.powertrain.toLowerCase().includes(filters.fuel.toLowerCase())) {
        return false
      }

      if (filters.price_max !== undefined && vehicle.msrp > filters.price_max) {
        return false
      }

      if (filters.ids && filters.ids.length > 0 && !filters.ids.includes(vehicle.id)) {
        return false
      }

      return true
    })
    .sort((left, right) => left.msrp - right.msrp || left.model.localeCompare(right.model))
    .slice(0, limit)
    .map((vehicle) => ({
      ...vehicle,
      score: 1,
      searchDocument: buildSearchDocument(vehicle),
    }))

const mapVehicleRecord = (vehicle: Vehicle) => ({
  ...vehicle,
  sourceImageUrl: vehicle.sourceImageUrl ?? null,
})

const getCollectionVehicleIds = (bodyStyle: string) =>
  vehicles
    .filter((vehicle) => vehicle.collections.includes(bodyStyle as (typeof vehicle.collections)[number]))
    .map((vehicle) => vehicle.id)

const toVehicle = (row: VehicleRow): SearchResult => {
  const seedVehicle = vehicles.find((vehicle) => vehicle.id === row.id)

  return {
    id: row.id,
    year: row.year,
    model: row.model,
    baseModelId: seedVehicle?.baseModelId ?? row.id,
    category: row.category,
    collections: seedVehicle?.collections ?? [row.category],
    powertrain: row.powertrain,
    msrp: row.msrp,
    shownPrice: row.shown_price,
    href: row.href,
    blurb: row.blurb,
    color: row.color,
    awards: row.awards ?? seedVehicle?.awards,
    faqs: row.faqs ?? seedVehicle?.faqs,
    safetyFeatures: row.safety_features ?? seedVehicle?.safetyFeatures,
    hybridAdvantages: row.hybrid_advantages ?? seedVehicle?.hybridAdvantages,
    electricAdvantages: row.electric_advantages ?? seedVehicle?.electricAdvantages,
    trims: row.trims ?? seedVehicle?.trims,
    sourceImageUrl: row.source_image_url ?? undefined,
    score: row.score,
    searchDocument: row.search_document,
  }
}

export const closePool = async () => {
  await pool.end()
}

export const ensureSchema = async () => {
  const schemaSql = await readFile(schemaPath, 'utf8')
  const sql = schemaSql.replaceAll('__EMBEDDING_DIMENSIONS__', String(config.embeddingDimensions))
  await pool.query(sql)
}

export const ingestVehicleCatalog = async () => {
  await ensureSchema()

  for (const vehicle of vehicles) {
    const searchDocument = buildSearchDocument(vehicle)
    const embedding = await createEmbedding(searchDocument)

    await pool.query(
      `
        insert into vehicle_catalog (
          id,
          year,
          model,
          category,
          powertrain,
          msrp,
          shown_price,
          href,
          blurb,
          color,
          awards,
          faqs,
          safety_features,
          hybrid_advantages,
          electric_advantages,
          trims,
          source_image_url,
          search_document,
          embedding,
          raw_payload
        )
        values (
          $1,
          $2,
          $3,
          $4,
          $5,
          $6,
          $7,
          $8,
          $9,
          $10,
          $11::jsonb,
          $12::jsonb,
          $13::jsonb,
          $14::jsonb,
          $15::jsonb,
          $16::jsonb,
          $17,
          $18,
          $19::vector,
          $20::jsonb
        )
        on conflict (id) do update
        set
          year = excluded.year,
          model = excluded.model,
          category = excluded.category,
          powertrain = excluded.powertrain,
          msrp = excluded.msrp,
          shown_price = excluded.shown_price,
          href = excluded.href,
          blurb = excluded.blurb,
          color = excluded.color,
          awards = excluded.awards,
          faqs = excluded.faqs,
          safety_features = excluded.safety_features,
          hybrid_advantages = excluded.hybrid_advantages,
          electric_advantages = excluded.electric_advantages,
          trims = excluded.trims,
          source_image_url = excluded.source_image_url,
          search_document = excluded.search_document,
          embedding = excluded.embedding,
          raw_payload = excluded.raw_payload,
          updated_at = now()
      `,
      [
        vehicle.id,
        vehicle.year,
        vehicle.model,
        vehicle.category,
        vehicle.powertrain,
        vehicle.msrp,
        vehicle.shownPrice,
        vehicle.href,
        vehicle.blurb,
        vehicle.color,
        JSON.stringify(vehicle.awards ?? null),
        JSON.stringify(vehicle.faqs ?? null),
        JSON.stringify(vehicle.safetyFeatures ?? null),
        JSON.stringify(vehicle.hybridAdvantages ?? null),
        JSON.stringify(vehicle.electricAdvantages ?? null),
        JSON.stringify(vehicle.trims ?? null),
        vehicle.sourceImageUrl ?? null,
        searchDocument,
        vectorLiteral(embedding),
        JSON.stringify(mapVehicleRecord(vehicle)),
      ],
    )
  }

  const countResult = await pool.query<{ count: string }>('select count(*)::text as count from vehicle_catalog')
  return {
    ingested: vehicles.length,
    total: Number(countResult.rows[0]?.count ?? '0'),
    provider: config.embeddingProvider,
    dimensions: config.embeddingDimensions,
  }
}

export const getHealth = async () => {
  try {
    await ensureSchema()
    const result = await pool.query<{ count: string }>('select count(*)::text as count from vehicle_catalog')
    return {
      ok: true,
      provider: config.embeddingProvider,
      plannerProvider: config.plannerProvider,
      plannerModel: config.plannerModel,
      dimensions: config.embeddingDimensions,
      documentCount: Number(result.rows[0]?.count ?? '0'),
    }
  } catch {
    return {
      ok: true,
      provider: 'local-catalog',
      plannerProvider: config.plannerProvider,
      plannerModel: config.plannerModel,
      dimensions: 0,
      documentCount: vehicles.length,
    }
  }
}

export const searchVehicles = async (query: string, limit = 4) => {
  try {
    await ensureSchema()
    const embedding = await createEmbedding(query)
    const result = await pool.query<VehicleRow>(
      `
        select
          id,
          year,
          model,
          category,
          powertrain,
          msrp,
          shown_price,
          href,
          blurb,
          color,
          awards,
          faqs,
          safety_features,
          hybrid_advantages,
          electric_advantages,
          trims,
          source_image_url,
          search_document,
          1 - (embedding <=> $1::vector) as score
        from vehicle_catalog
        order by embedding <=> $1::vector
        limit $2
      `,
      [vectorLiteral(embedding), limit],
    )

    return result.rows.map((row) => toVehicle(row))
  } catch {
    return localSearchVehicles(query, limit)
  }
}

export const searchVehiclesSql = async (filters: FilterState, limit = 24) => {
  try {
    await ensureSchema()

    const query = buildSearchVehiclesSqlQuery(filters, limit)

    const result = await pool.query<VehicleRow>(query.text, query.values)

    return result.rows.map((row) => toVehicle(row))
  } catch {
    return localFilterVehicles(filters, limit)
  }
}

export const buildSearchVehiclesSqlQuery = (filters: FilterState, limit = 24): SqlQueryParts => {
  const whereClauses: string[] = []
  const parameters: Array<string | number | string[]> = []

  if (filters.body_style) {
    parameters.push(getCollectionVehicleIds(filters.body_style))
    whereClauses.push(`id = any($${parameters.length}::text[])`)
  }

  if (filters.fuel) {
    parameters.push(`%${filters.fuel.toLowerCase()}%`)
    whereClauses.push(`lower(powertrain) like $${parameters.length}`)
  }

  if (filters.price_max !== undefined) {
    parameters.push(filters.price_max)
    whereClauses.push(`msrp <= $${parameters.length}`)
  }

  if (filters.ids && filters.ids.length > 0) {
    parameters.push(filters.ids)
    whereClauses.push(`id = any($${parameters.length}::text[])`)
  }

  parameters.push(limit)

  const whereSql = whereClauses.length > 0 ? `where ${whereClauses.join(' and ')}` : ''

  return {
    text: `
      select
        id,
        year,
        model,
        category,
        powertrain,
        msrp,
        shown_price,
        href,
        blurb,
        color,
        awards,
        faqs,
        safety_features,
        hybrid_advantages,
        electric_advantages,
        trims,
        source_image_url,
        search_document,
        1::float8 as score
      from vehicle_catalog
      ${whereSql}
      order by msrp asc, model asc
      limit $${parameters.length}
    `,
    values: parameters,
  }
}

export const buildSearchSummary = (query: string, hits: SearchResult[]) => {
  if (hits.length === 0) {
    return `No pgvector matches were found yet for "${query}". Run the ingestion step first or broaden the query.`
  }

  const lead = hits[0]
  return `Top pgvector match for "${query}": ${lead.year} ${lead.model} starting at $${lead.msrp.toLocaleString()}. ${lead.blurb}`
}
