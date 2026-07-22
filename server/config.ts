export type EmbeddingProvider = 'mock' | 'openai'
export type PlannerProvider = 'heuristic' | 'openai'

export type AppConfig = {
  port: number
  databaseUrl: string
  embeddingProvider: EmbeddingProvider
  embeddingModel: string
  embeddingDimensions: number
  openAiApiKey?: string
  plannerProvider: PlannerProvider
  plannerModel: string
  plannerMaxIterations: number
  jwtAccessSecret: string
  jwtAccessTtlSeconds: number
  refreshTokenTtlDays: number
  authCookieSecure: boolean
}

const parseInteger = (value: string | undefined, fallback: number) => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

export const getConfig = (): AppConfig => {
  const embeddingProvider = (process.env.EMBEDDING_PROVIDER ?? 'mock') as EmbeddingProvider
  const plannerProvider = (process.env.PLANNER_PROVIDER ?? 'heuristic') as PlannerProvider
  const defaultDimensions = embeddingProvider === 'openai' ? 1536 : 256

  return {
    port: parseInteger(process.env.PORT, 8787),
    databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/hyundai_clone',
    embeddingProvider,
    embeddingModel: process.env.EMBEDDING_MODEL ?? 'text-embedding-3-small',
    embeddingDimensions: parseInteger(process.env.EMBEDDING_DIMENSIONS, defaultDimensions),
    openAiApiKey: process.env.OPENAI_API_KEY,
    plannerProvider,
    plannerModel: process.env.PLANNER_MODEL ?? 'gpt-5.4',
    plannerMaxIterations: parseInteger(process.env.PLANNER_MAX_ITERATIONS, 6),
    jwtAccessSecret: process.env.JWT_ACCESS_SECRET ?? 'development-access-secret-change-me',
    jwtAccessTtlSeconds: parseInteger(process.env.JWT_ACCESS_TTL_SECONDS, 900),
    refreshTokenTtlDays: parseInteger(process.env.REFRESH_TOKEN_TTL_DAYS, 30),
    authCookieSecure: (process.env.AUTH_COOKIE_SECURE ?? 'false').toLowerCase() === 'true',
  }
}
