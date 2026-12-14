import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { neonConfig, Pool, type PoolClient } from '@neondatabase/serverless'
import * as ws from 'ws'
// Use WebSocket transport so queries tunnel over port 443 (HTTPS) instead of
// the native Postgres port 5432, which is commonly blocked by corporate firewalls.
neonConfig.webSocketConstructor = ws.WebSocket
import { vehicles as staticVehicles, type Vehicle, type VehicleOffer } from '../src/data/hyundaiData.ts'
import type { FilterState } from '../shared/agent.js'
import type { SessionEvent } from '../shared/sessionEvents.js'
import { filterLocalVehicles as filterCatalogVehicles } from './agent/catalog.js'
import { getCatalogVehicle, getCatalogVehicles } from './catalogStore.js'
import { getConfig } from './config.js'
import { createEmbedding, vectorLiteral } from './embeddings.js'
import type { HeroSlide } from '../shared/hero.js'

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

export type ConversationIdentity = { userId: string } | { guestSessionId: string }

export type ConversationRecord = {
  id: string
  identityType: 'guest' | 'user'
  userId: string | null
  guestSessionId: string | null
  createdAt: string
  updatedAt: string
  lastActiveAt: string
}

export type ConversationMessageRecord = {
  id: string
  conversationId: string
  sender: 'user' | 'assistant'
  content: string
  createdAt: string
}

export type InteractionEventRecord = {
  id: string
  conversationId: string
  eventType: string
  payload: Record<string, unknown>
  createdAt: string
}

export type ConversationStateRecord = {
  conversationId: string
  uiState: Record<string, unknown>
  lastActions: object[]
  lastUiAction: object | null
  updatedAt: string
}

export type UserRecord = {
  id: string
  name: string | null
  email: string
  passwordHash: string
  createdAt: string
  updatedAt: string
  lastActiveAt: string
}

export type AuthSessionRecord = {
  id: string
  userId: string
  sessionFamilyId: string
  refreshTokenHash: string
  refreshExpiresAt: string
  replacedAt: string | null
  replacedBySessionId: string | null
  revokedAt: string | null
  revokeReason: string | null
  createdAt: string
  lastSeenAt: string
}

type ConversationRow = {
  id: string
  identity_type: 'guest' | 'user'
  user_id: string | null
  guest_session_id: string | null
  created_at: string
  updated_at: string
  last_active_at: string
}

type ConversationMessageRow = {
  id: string
  conversation_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

type InteractionEventRow = {
  id: string
  conversation_id: string
  ui_action: {
    event_type?: string
    payload?: Record<string, unknown>
  } | null
  created_at: string
}

type ConversationStateRow = {
  conversation_id: string
  ui_state: Record<string, unknown>
  last_actions: object[]
  last_ui_action: object | null
  updated_at: string
}

type UserRow = {
  id: string
  name: string | null
  email: string
  password_hash: string
  created_at: string
  updated_at: string
  last_active_at: string
}

type AuthSessionRow = {
  id: string
  user_id: string
  session_family_id: string
  refresh_token_hash: string
  refresh_expires_at: string
  replaced_at: string | null
  replaced_by_session_id: string | null
  revoked_at: string | null
  revoke_reason: string | null
  created_at: string
  last_seen_at: string
}

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>

const config = getConfig()
const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 5,
  idleTimeoutMillis: 20_000,
  connectionTimeoutMillis: 30_000,
})

// Discard connections that are killed server-side (e.g. Neon idle-timeout) so
// the pool recreates them on the next request rather than serving a dead socket.
pool.on('error', (err: Error, _client: PoolClient) => {
  console.warn(JSON.stringify({ timestamp: new Date().toISOString(), scope: 'pool.error', message: err.message }))
})
let schemaReadyPromise: Promise<void> | null = null

const readErrorName = (error: unknown) => (error instanceof Error ? error.name : 'UnknownError')
const readErrorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

const logDbWarning = (scope: string, error: unknown) => {
  console.warn(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      scope,
      errorType: readErrorName(error),
      message: readErrorMessage(error),
    }),
  )
}

const currentDirectory = dirname(fileURLToPath(import.meta.url))
const schemaPath = resolve(currentDirectory, './sql/schema.sql')
// Change-tracking columns + vehicle_offers, shared with the scraper (scraper/db.ts).
const scraperMigrationPath = resolve(currentDirectory, './sql/002_scraper_sync.sql')
const conversationSelectColumns = `
  id,
  identity_type,
  user_id,
  guest_session_id,
  created_at,
  updated_at,
  last_active_at
`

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

const buildFeatureSearchNeedle = (value: string) => `%${normalize(value).replace(/\s+/g, '%')}%`

const tokenize = (value: string) =>
  normalize(value)
    .split(/\s+/)
    .filter(Boolean)

const stopWords = new Set(['a', 'an', 'the', 'me', 'with', 'for', 'to', 'of', 'and', 'can', 'you', 'provide', 'list'])

const localSearchVehicles = (query: string, limit = 4): SearchResult[] => {
  const tokens = tokenize(query)

  return getCatalogVehicles()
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
  filterCatalogVehicles(filters)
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
  getCatalogVehicles()
    .filter((vehicle) => vehicle.collections.includes(bodyStyle as (typeof vehicle.collections)[number]))
    .map((vehicle) => vehicle.id)

const toVehicle = (row: VehicleRow): SearchResult => {
  const seedVehicle = getCatalogVehicle(row.id) ?? undefined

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

const mapConversation = (row: ConversationRow): ConversationRecord => ({
  id: row.id,
  identityType: row.identity_type,
  userId: row.user_id,
  guestSessionId: row.guest_session_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lastActiveAt: row.last_active_at,
})

const mapConversationMessage = (row: ConversationMessageRow): ConversationMessageRecord => ({
  id: row.id,
  conversationId: row.conversation_id,
  sender: row.role,
  content: row.content,
  createdAt: row.created_at,
})

const mapInteractionEvent = (row: InteractionEventRow): InteractionEventRecord => ({
  id: row.id,
  conversationId: row.conversation_id,
  eventType: row.ui_action?.event_type ?? 'unknown',
  payload: row.ui_action?.payload ?? {},
  createdAt: row.created_at,
})

const mapConversationState = (row: ConversationStateRow): ConversationStateRecord => ({
  conversationId: row.conversation_id,
  uiState: row.ui_state,
  lastActions: row.last_actions,
  lastUiAction: row.last_ui_action,
  updatedAt: row.updated_at,
})

const mapUser = (row: UserRow): UserRecord => ({
  id: row.id,
  name: row.name,
  email: row.email,
  passwordHash: row.password_hash,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lastActiveAt: row.last_active_at,
})

const mapAuthSession = (row: AuthSessionRow): AuthSessionRecord => ({
  id: row.id,
  userId: row.user_id,
  sessionFamilyId: row.session_family_id,
  refreshTokenHash: row.refresh_token_hash,
  refreshExpiresAt: row.refresh_expires_at,
  replacedAt: row.replaced_at,
  replacedBySessionId: row.replaced_by_session_id,
  revokedAt: row.revoked_at,
  revokeReason: row.revoke_reason,
  createdAt: row.created_at,
  lastSeenAt: row.last_seen_at,
})

const isMoreRecentState = (candidate: ConversationStateRow, current: ConversationStateRow | undefined) => {
  if (!current) {
    return true
  }

  return Date.parse(candidate.updated_at) > Date.parse(current.updated_at)
}

const touchConversation = async (queryable: Queryable, conversationId: string) => {
  await queryable.query(
    `
      update conversations
      set updated_at = now(),
          last_active_at = now()
      where id = $1
    `,
    [conversationId],
  )
}

const withTransaction = async <T>(work: (client: PoolClient) => Promise<T>) => {
  const client = await pool.connect()

  try {
    await client.query('begin')
    const result = await work(client)
    await client.query('commit')
    return result
  } catch (error) {
    try {
      await client.query('rollback')
    } catch (rollbackError) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          scope: 'storage.withTransaction.rollback',
          originalErrorType: readErrorName(error),
          originalMessage: readErrorMessage(error),
          rollbackErrorType: readErrorName(rollbackError),
          rollbackMessage: readErrorMessage(rollbackError),
        }),
      )
    }

    throw error
  } finally {
    client.release()
  }
}

const upsertGuestSession = async (queryable: Queryable, guestSessionId: string, upgradedToUserId?: string) => {
  await queryable.query(
    `
      insert into guest_sessions (id, upgraded_to_user_id, last_active_at)
      values ($1, $2, now())
      on conflict (id) do update
      set upgraded_to_user_id = coalesce(excluded.upgraded_to_user_id, guest_sessions.upgraded_to_user_id),
          last_active_at = now()
    `,
    [guestSessionId, upgradedToUserId ?? null],
  )
}

const upsertUserConversation = async (queryable: Queryable, userId: string) => {
  const result = await queryable.query<ConversationRow>(
    `
      insert into conversations (id, identity_type, user_id)
      values ($1, 'user', $2)
      on conflict (user_id) where user_id is not null
      do update set updated_at = now(), last_active_at = now()
      returning ${conversationSelectColumns}
    `,
    [randomUUID(), userId],
  )

  return mapConversation(result.rows[0])
}

const upsertGuestConversation = async (queryable: Queryable, guestSessionId: string) => {
  const result = await queryable.query<ConversationRow>(
    `
      insert into conversations (id, identity_type, guest_session_id)
      values ($1, 'guest', $2)
      on conflict (guest_session_id) where guest_session_id is not null
      do update set updated_at = now(), last_active_at = now()
      returning ${conversationSelectColumns}
    `,
    [randomUUID(), guestSessionId],
  )

  return mapConversation(result.rows[0])
}

export const closePool = async () => {
  schemaReadyPromise = null
  await pool.end()
}

const runEnsureSchema = async () => {
  const files = await Promise.all([readFile(schemaPath, 'utf8'), readFile(scraperMigrationPath, 'utf8')])
  const sql = files.join('\n').replaceAll('__EMBEDDING_DIMENSIONS__', String(config.embeddingDimensions))
  await pool.query(sql)
}

export const ensureSchema = async () => {
  if (!schemaReadyPromise) {
    schemaReadyPromise = runEnsureSchema().catch((error) => {
      logDbWarning('storage.ensureSchema', error)
      schemaReadyPromise = null
      throw error
    })
  }

  await schemaReadyPromise
}

export const getOrCreateConversation = async (identity: ConversationIdentity) => {
  try {
    await ensureSchema()

    if ('guestSessionId' in identity) {
      await upsertGuestSession(pool, identity.guestSessionId)
      return upsertGuestConversation(pool, identity.guestSessionId)
    }

    return upsertUserConversation(pool, identity.userId)
  } catch (error) {
    logDbWarning('storage.getOrCreateConversation', error)
    throw error
  }
}

export const createUser = async ({
  name,
  email,
  passwordHash,
}: {
  name: string
  email: string
  passwordHash: string
}) => {
  await ensureSchema()

  const result = await pool.query<UserRow>(
    `
      insert into users (id, name, email, password_hash)
      values ($1, $2, $3, $4)
      returning id, name, email, password_hash, created_at, updated_at, last_active_at
    `,
    [randomUUID(), name, email, passwordHash],
  )

  return mapUser(result.rows[0])
}

export const findUserByEmail = async (email: string) => {
  await ensureSchema()

  const result = await pool.query<UserRow>(
    `
      select id, name, email, password_hash, created_at, updated_at, last_active_at
      from users
      where lower(email) = lower($1)
      limit 1
    `,
    [email],
  )

  const row = result.rows[0]
  return row ? mapUser(row) : null
}

export const findUserById = async (id: string) => {
  await ensureSchema()

  const result = await pool.query<UserRow>(
    `
      select id, name, email, password_hash, created_at, updated_at, last_active_at
      from users
      where id = $1
      limit 1
    `,
    [id],
  )

  const row = result.rows[0]
  return row ? mapUser(row) : null
}

export const createAuthSession = async ({
  userId,
  sessionFamilyId,
  refreshTokenHash,
  refreshExpiresAt,
}: {
  userId: string
  sessionFamilyId: string
  refreshTokenHash: string
  refreshExpiresAt: Date
}) => {
  await ensureSchema()

  const result = await pool.query<AuthSessionRow>(
    `
      insert into auth_sessions (
        id,
        user_id,
        session_family_id,
        refresh_token_hash,
        refresh_expires_at
      )
      values ($1, $2, $3, $4, $5)
      returning
        id,
        user_id,
        session_family_id,
        refresh_token_hash,
        refresh_expires_at,
        replaced_at,
        replaced_by_session_id,
        revoked_at,
        revoke_reason,
        created_at,
        last_seen_at
    `,
    [randomUUID(), userId, sessionFamilyId, refreshTokenHash, refreshExpiresAt],
  )

  return mapAuthSession(result.rows[0])
}

export const getAuthSessionByRefreshTokenHash = async (refreshTokenHash: string) => {
  await ensureSchema()

  const result = await pool.query<AuthSessionRow>(
    `
      select
        id,
        user_id,
        session_family_id,
        refresh_token_hash,
        refresh_expires_at,
        replaced_at,
        replaced_by_session_id,
        revoked_at,
        revoke_reason,
        created_at,
        last_seen_at
      from auth_sessions
      where refresh_token_hash = $1
      limit 1
    `,
    [refreshTokenHash],
  )

  const row = result.rows[0]
  return row ? mapAuthSession(row) : null
}

export const revokeAuthSessionFamily = async (sessionFamilyId: string, revokeReason: string) => {
  await ensureSchema()

  await pool.query(
    `
      update auth_sessions
      set revoked_at = now(),
          revoke_reason = $2
      where session_family_id = $1
        and revoked_at is null
    `,
    [sessionFamilyId, revokeReason],
  )
}

export const revokeAuthSessionByRefreshTokenHash = async (refreshTokenHash: string, revokeReason: string) => {
  await ensureSchema()

  const result = await pool.query(
    `
      update auth_sessions
      set revoked_at = now(),
          revoke_reason = $2,
          last_seen_at = now()
      where refresh_token_hash = $1
        and revoked_at is null
    `,
    [refreshTokenHash, revokeReason],
  )

  return (result.rowCount ?? 0) > 0
}

export const rotateAuthSession = async (
  sessionId: string,
  newRefreshTokenHash: string,
  newRefreshExpiresAt: Date,
) => {
  await ensureSchema()

  return withTransaction(async (client) => {
    const currentSessionResult = await client.query<AuthSessionRow>(
      `
        select
          id,
          user_id,
          session_family_id,
          refresh_token_hash,
          refresh_expires_at,
          replaced_at,
          replaced_by_session_id,
          revoked_at,
          revoke_reason,
          created_at,
          last_seen_at
        from auth_sessions
        where id = $1
        for update
      `,
      [sessionId],
    )
    const currentSession = currentSessionResult.rows[0]

    if (!currentSession) {
      return null
    }

    const nextSessionId = randomUUID()
    const rotatedSessionResult = await client.query<AuthSessionRow>(
      `
        insert into auth_sessions (
          id,
          user_id,
          session_family_id,
          refresh_token_hash,
          refresh_expires_at
        )
        values ($1, $2, $3, $4, $5)
        returning
          id,
          user_id,
          session_family_id,
          refresh_token_hash,
          refresh_expires_at,
          replaced_at,
          replaced_by_session_id,
          revoked_at,
          revoke_reason,
          created_at,
          last_seen_at
      `,
      [
        nextSessionId,
        currentSession.user_id,
        currentSession.session_family_id,
        newRefreshTokenHash,
        newRefreshExpiresAt,
      ],
    )

    await client.query(
      `
        update auth_sessions
        set revoked_at = now(),
            revoke_reason = coalesce(revoke_reason, 'rotated'),
            replaced_at = now(),
            replaced_by_session_id = $2,
            last_seen_at = now()
        where id = $1
      `,
      [sessionId, nextSessionId],
    )

    return mapAuthSession(rotatedSessionResult.rows[0])
  })
}

export const getConversationMessages = async (conversationId: string, limit = 100) => {
  await ensureSchema()

  const result = await pool.query<ConversationMessageRow>(
    `
      select id, conversation_id, role, content, created_at
      from (
        select id, conversation_id, role, content, created_at
        from conversation_messages
        where conversation_id = $1
        order by created_at desc
        limit $2
      ) recent_messages
      order by created_at asc
    `,
    [conversationId, limit],
  )

  return result.rows.map((row) => mapConversationMessage(row))
}

export const appendMessage = async (
  conversationId: string,
  sender: 'user' | 'assistant',
  content: string,
) => {
  await ensureSchema()

  const result = await pool.query<ConversationMessageRow>(
    `
      insert into conversation_messages (id, conversation_id, role, content)
      values ($1, $2, $3, $4)
      returning id, conversation_id, role, content, created_at
    `,
    [randomUUID(), conversationId, sender, content],
  )

  await touchConversation(pool, conversationId)

  return mapConversationMessage(result.rows[0])
}

export const recordInteractionEvent = async (
  conversationId: string,
  eventType: string,
  payload: Record<string, unknown>,
) => {
  await ensureSchema()

  const result = await pool.query<InteractionEventRow>(
    `
      insert into ui_interaction_events (id, conversation_id, ui_action, input_source)
      values ($1, $2, $3::jsonb, null)
      returning id, conversation_id, ui_action, created_at
    `,
    [randomUUID(), conversationId, JSON.stringify({ event_type: eventType, payload })],
  )

  await touchConversation(pool, conversationId)

  return mapInteractionEvent(result.rows[0])
}

export const upsertConversationState = async (
  conversationId: string,
  uiState: Record<string, unknown>,
  lastActions: object[],
) => {
  await ensureSchema()

  const lastUiAction = lastActions.at(-1) ?? null
  const result = await pool.query<ConversationStateRow>(
    `
      insert into conversation_state (conversation_id, ui_state, last_actions, last_ui_action, updated_at)
      values ($1, $2::jsonb, $3::jsonb, $4::jsonb, now())
      on conflict (conversation_id) do update
      set ui_state = excluded.ui_state,
          last_actions = excluded.last_actions,
          last_ui_action = excluded.last_ui_action,
          updated_at = now()
      returning conversation_id, ui_state, last_actions, last_ui_action, updated_at
    `,
    [conversationId, JSON.stringify(uiState), JSON.stringify(lastActions), JSON.stringify(lastUiAction)],
  )

  await touchConversation(pool, conversationId)

  return mapConversationState(result.rows[0])
}

export const getConversationState = async (conversationId: string) => {
  await ensureSchema()

  const result = await pool.query<ConversationStateRow>(
    `
      select conversation_id, ui_state, last_actions, last_ui_action, updated_at
      from conversation_state
      where conversation_id = $1
    `,
    [conversationId],
  )

  const row = result.rows[0]
  return row ? mapConversationState(row) : null
}

export const getLatestInteractionEvent = async (conversationId: string, eventTypes: string[]) => {
  await ensureSchema()

  const result = await pool.query<InteractionEventRow>(
    `
      select id, conversation_id, ui_action, created_at
      from ui_interaction_events
      where conversation_id = $1
        and ui_action->>'event_type' = any($2::text[])
      order by created_at desc
      limit 1
    `,
    [conversationId, eventTypes],
  )

  const row = result.rows[0]
  return row ? mapInteractionEvent(row) : null
}

export const reparentGuestConversation = async (guestSessionId: string, userId: string) => {
  await ensureSchema()

  return withTransaction(async (client) => {
    await upsertGuestSession(client, guestSessionId, userId)

    const guestConversationResult = await client.query<ConversationRow>(
      `
        select ${conversationSelectColumns}
        from conversations
        where guest_session_id = $1
        for update
      `,
      [guestSessionId],
    )
    const existingUserConversationResult = await client.query<ConversationRow>(
      `
        select ${conversationSelectColumns}
        from conversations
        where user_id = $1
        for update
      `,
      [userId],
    )

    const guestConversation = guestConversationResult.rows[0]
    const existingUserConversation = existingUserConversationResult.rows[0]

    if (!guestConversation) {
      return existingUserConversation ? mapConversation(existingUserConversation) : upsertUserConversation(client, userId)
    }

    if (existingUserConversation && existingUserConversation.id !== guestConversation.id) {
      await client.query(
        `
          update conversation_messages
          set conversation_id = $1
          where conversation_id = $2
        `,
        [existingUserConversation.id, guestConversation.id],
      )
      await client.query(
        `
          update ui_interaction_events
          set conversation_id = $1
          where conversation_id = $2
        `,
        [existingUserConversation.id, guestConversation.id],
      )

      const guestStateResult = await client.query<ConversationStateRow>(
        `
          select conversation_id, ui_state, last_actions, last_ui_action, updated_at
          from conversation_state
          where conversation_id = $1
        `,
        [guestConversation.id],
      )
      const guestState = guestStateResult.rows[0]

      const userStateResult = await client.query<ConversationStateRow>(
        `
          select conversation_id, ui_state, last_actions, last_ui_action, updated_at
          from conversation_state
          where conversation_id = $1
        `,
        [existingUserConversation.id],
      )
      const userState = userStateResult.rows[0]

      if (guestState && isMoreRecentState(guestState, userState)) {
        await client.query(
          `
            insert into conversation_state (conversation_id, ui_state, last_actions, last_ui_action, updated_at)
            values ($1, $2::jsonb, $3::jsonb, $4::jsonb, now())
            on conflict (conversation_id) do update
            set ui_state = excluded.ui_state,
                last_actions = excluded.last_actions,
                last_ui_action = excluded.last_ui_action,
                updated_at = now()
          `,
          [
            existingUserConversation.id,
            JSON.stringify(guestState.ui_state),
            JSON.stringify(guestState.last_actions),
            JSON.stringify(guestState.last_ui_action),
          ],
        )
      }

      await client.query('delete from conversations where id = $1', [guestConversation.id])
      await touchConversation(client, existingUserConversation.id)

      const refreshedUserConversation = await client.query<ConversationRow>(
        `
          select ${conversationSelectColumns}
          from conversations
          where id = $1
        `,
        [existingUserConversation.id],
      )

      return mapConversation(refreshedUserConversation.rows[0])
    }

    const upgradedConversation = await client.query<ConversationRow>(
      `
        update conversations
        set identity_type = 'user',
            user_id = $2,
            guest_session_id = null,
            updated_at = now(),
            last_active_at = now()
        where id = $1
        returning ${conversationSelectColumns}
      `,
      [guestConversation.id, userId],
    )

    return mapConversation(upgradedConversation.rows[0])
  })
}

export const saveGuestSessionEvents = async (
  guestSessionId: string,
  events: SessionEvent[],
): Promise<void> => {
  await ensureSchema()
  await pool.query(
    `
      update guest_sessions
      set session_events = $2::jsonb,
          last_active_at = now()
      where id = $1
    `,
    [guestSessionId, JSON.stringify(events)],
  )
}

export const getGuestSessionEvents = async (
  guestSessionId: string,
): Promise<SessionEvent[] | null> => {
  await ensureSchema()
  const result = await pool.query<{ session_events: SessionEvent[] | null }>(
    `select session_events from guest_sessions where id = $1`,
    [guestSessionId],
  )
  return result.rows[0]?.session_events ?? null
}

export const ingestVehicleCatalog = async () => {
  await ensureSchema()

  for (const vehicle of staticVehicles) {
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
          -- Static seed data overwrote scraped fields: force the next scrape to rewrite this row.
          content_hash = null,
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
    ingested: staticVehicles.length,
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
      documentCount: getCatalogVehicles().length,
    }
  }
}

type CatalogRow = {
  id: string
  year: number
  model: string
  category: Vehicle['category']
  powertrain: string
  msrp: number
  shown_price: number
  href: string
  source_image_url: string | null
  raw_payload: Partial<Vehicle> | null
}

type OfferRow = {
  vehicle_id: string
  offer_type: VehicleOffer['offerType']
  title: string
  variant: string | null
  model_year: number | null
  region: string
  amount: string | null
  apr: string | null
  term_months: number | null
  monthly_payment: string | null
  due_at_signing: string | null
  valid_from: string | null
  valid_to: string | null
  source_url: string
}

const toNumberOrNull = (value: string | null) => (value === null ? null : Number(value))

const toVehicleOffer = (row: OfferRow): VehicleOffer => ({
  offerType: row.offer_type,
  title: row.title,
  variant: row.variant,
  modelYear: row.model_year,
  region: row.region,
  amount: toNumberOrNull(row.amount),
  apr: toNumberOrNull(row.apr),
  termMonths: row.term_months,
  monthlyPayment: toNumberOrNull(row.monthly_payment),
  dueAtSigning: toNumberOrNull(row.due_at_signing),
  validFrom: row.valid_from,
  validTo: row.valid_to,
  sourceUrl: row.source_url,
})

/**
 * Active vehicles (with current offers) for the read-only catalog API and the
 * agent's in-memory catalog. Only explicitly selected columns are read; the
 * Vehicle document in raw_payload is overlaid with the authoritative columns.
 */
export const loadActiveCatalog = async (): Promise<Vehicle[]> => {
  await ensureSchema()
  const [vehicleResult, offerResult] = await Promise.all([
    pool.query<CatalogRow>(`
      select id, year, model, category, powertrain, msrp, shown_price, href, source_image_url, raw_payload
      from vehicle_catalog
      where is_active
      order by msrp asc, model asc
    `),
    pool.query<OfferRow>(`
      select vehicle_id, offer_type, title, variant, model_year, region, amount::text, apr::text, term_months,
             monthly_payment::text, due_at_signing::text, valid_from::text, valid_to::text, source_url
      from vehicle_offers
      where is_active and vehicle_id is not null and (valid_to is null or valid_to >= current_date)
      order by vehicle_id, offer_type, valid_to nulls last
    `),
  ])

  const offersByVehicle = new Map<string, VehicleOffer[]>()
  for (const row of offerResult.rows) {
    const list = offersByVehicle.get(row.vehicle_id) ?? []
    list.push(toVehicleOffer(row))
    offersByVehicle.set(row.vehicle_id, list)
  }

  const staticById = new Map(staticVehicles.map((vehicle) => [vehicle.id, vehicle]))
  return vehicleResult.rows.map((row) => {
    const payload = row.raw_payload ?? {}
    const seed = staticById.get(row.id)
    const collections = Array.isArray(payload.collections) ? payload.collections : (seed?.collections ?? [row.category])
    return {
      ...seed,
      ...payload,
      id: row.id,
      year: row.year,
      model: row.model,
      baseModelId: payload.baseModelId ?? seed?.baseModelId ?? row.id,
      category: row.category,
      collections,
      powertrain: row.powertrain,
      msrp: row.msrp,
      shownPrice: row.shown_price,
      href: row.href,
      blurb: payload.blurb ?? seed?.blurb ?? '',
      color: payload.color ?? seed?.color ?? '',
      sourceImageUrl: row.source_image_url ?? payload.sourceImageUrl ?? seed?.sourceImageUrl,
      offers: offersByVehicle.get(row.id) ?? [],
    }
  })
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
        where is_active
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
  // Seats, drivetrain and safety features live in the catalog document, which the
  // in-memory catalog (loaded from vehicle_catalog) already filters on.
  if (filters.feature_query || filters.seats_min !== undefined || filters.seats_max !== undefined || filters.drivetrain) {
    return localFilterVehicles(filters, limit)
  }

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
  // Vehicles the scraper no longer finds on hyundaiusa.com are kept but hidden.
  const whereClauses: string[] = ['is_active']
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

  if (filters.feature_query) {
    parameters.push(buildFeatureSearchNeedle(filters.feature_query))
    whereClauses.push(`exists (
      select 1
      from jsonb_array_elements(coalesce(safety_features, '[]'::jsonb)) as feature
      where lower(regexp_replace(coalesce(feature->>'slug', '') || ' ' || coalesce(feature->>'name', '') || ' ' || coalesce(feature->>'description', ''), '[^a-z0-9\\s-]', ' ', 'g')) like $${parameters.length}
    )`)
  }

  parameters.push(limit)

  const whereSql = `where ${whereClauses.join(' and ')}`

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

type HeroSlideRow = {
  id: string
  variant: HeroSlide['variant']
  eyebrow: string | null
  headline: string | null
  subhead: string | null
  body: string | null
  offers: HeroSlide['offers'] | null
  cta_label: string | null
  cta_href: string | null
  desktop_image_url: string
  mobile_image_url: string | null
  legal: string | null
}

/** Active homepage hero slides in site order. */
export const loadHeroSlides = async (): Promise<HeroSlide[]> => {
  await ensureSchema()
  const result = await pool.query<HeroSlideRow>(`
    select id, variant, eyebrow, headline, subhead, body, offers, cta_label, cta_href,
           desktop_image_url, mobile_image_url, legal
    from hero_slides
    where is_active
    order by position asc
  `)
  return result.rows.map((row) => ({
    id: row.id,
    variant: row.variant,
    eyebrow: row.eyebrow,
    headline: row.headline,
    subhead: row.subhead,
    body: row.body,
    offers: row.offers ?? [],
    ctaLabel: row.cta_label,
    ctaHref: row.cta_href,
    desktopImageUrl: row.desktop_image_url,
    mobileImageUrl: row.mobile_image_url,
    legal: row.legal,
  }))
}

export type OfferSearchFilters = {
  vehicle_ids?: string[]
  offer_type?: VehicleOffer['offerType']
  body_style?: string
  /** Only finance offers at or below this APR, e.g. 0 for "0% APR". */
  apr_max?: number
  /** Only offers with exactly this term, e.g. 60. */
  term_months?: number
  /** Only lease offers at or below this monthly payment. */
  monthly_max?: number
  limit?: number
}

export type OfferSearchHit = VehicleOffer & { vehicleId: string; model: string }

const offerTypeRank = `case offer_type when 'finance' then 0 when 'cash' then 1 when 'lease' then 2 else 3 end`

/**
 * Structured offer retrieval for the chatbot. Only active, unexpired offers that are
 * linked to an active vehicle are returned. Falls back to the in-memory catalog.
 */
export const searchOffersSql = async (filters: OfferSearchFilters): Promise<OfferSearchHit[]> => {
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50)
  const vehicleIds = filters.vehicle_ids?.length
    ? filters.vehicle_ids
    : filters.body_style
      ? getCollectionVehicleIds(filters.body_style)
      : null

  try {
    await ensureSchema()
    const result = await pool.query<OfferRow & { model: string }>(
      `
        select o.vehicle_id, o.offer_type, o.title, o.variant, o.model_year, o.region, o.amount::text, o.apr::text,
               o.term_months, o.monthly_payment::text, o.due_at_signing::text, o.valid_from::text, o.valid_to::text,
               o.source_url, v.model
        from vehicle_offers o
        join vehicle_catalog v on v.id = o.vehicle_id and v.is_active
        where o.is_active
          and (o.valid_to is null or o.valid_to >= current_date)
          and ($1::text[] is null or o.vehicle_id = any($1::text[]))
          and ($2::text is null or o.offer_type = $2)
          and ($4::numeric is null or (o.offer_type = 'finance' and o.apr <= $4))
          and ($5::int is null or o.term_months = $5)
          and ($6::numeric is null or (o.offer_type = 'lease' and o.monthly_payment <= $6))
        order by ${offerTypeRank}, o.apr asc nulls last, o.monthly_payment asc nulls last, o.amount desc nulls last
        limit $3
      `,
      [vehicleIds, filters.offer_type ?? null, limit, filters.apr_max ?? null, filters.term_months ?? null, filters.monthly_max ?? null],
    )
    return result.rows.map((row) => ({ ...toVehicleOffer(row), vehicleId: row.vehicle_id, model: row.model }))
  } catch {
    return getCatalogVehicles()
      .filter((vehicle) => !vehicleIds || vehicleIds.includes(vehicle.id))
      .flatMap((vehicle) =>
        (vehicle.offers ?? [])
          .filter((offer) => !filters.offer_type || offer.offerType === filters.offer_type)
          .filter((offer) => filters.apr_max === undefined || (offer.offerType === 'finance' && offer.apr !== null && offer.apr <= filters.apr_max))
          .filter((offer) => filters.term_months === undefined || offer.termMonths === filters.term_months)
          .filter(
            (offer) =>
              filters.monthly_max === undefined ||
              (offer.offerType === 'lease' && offer.monthlyPayment !== null && offer.monthlyPayment <= filters.monthly_max),
          )
          .map((offer) => ({ ...offer, vehicleId: vehicle.id, model: vehicle.model })),
      )
      .slice(0, limit)
  }
}
