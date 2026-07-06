import express, { type NextFunction, type Request, type Response } from 'express'
import { getConfig } from './config.js'
import { executeAgentTurn } from './agent/service.js'
import { buildSearchSummary, getHealth, ingestVehicleCatalog, searchVehicles, searchVehiclesSql } from './storage.js'

const config = getConfig()
const app = express()

app.disable('x-powered-by')

app.use(express.json())

const asyncRoute = (handler: (request: Request, response: Response) => Promise<void>) =>
  (request: Request, response: Response, next: NextFunction) => {
    void Promise.resolve(handler(request, response)).catch(next)
  }

const readErrorMessage = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error')

const readErrorStatus = (error: unknown) => {
  if (error instanceof Error && error.name === 'PlannerUpstreamError') {
    return 502
  }

  if (typeof error === 'object' && error !== null) {
    const status = 'status' in error ? error.status : 'statusCode' in error ? error.statusCode : undefined
    if (typeof status === 'number' && status >= 400 && status < 600) {
      return status
    }
  }

  return 500
}

app.get('/api/health', asyncRoute(async (_request, response) => {
  response.json(await getHealth())
}))

app.post('/api/admin/ingest/vehicles', asyncRoute(async (_request, response) => {
  response.json(await ingestVehicleCatalog())
}))

app.post('/api/search', asyncRoute(async (request, response) => {
  const query = typeof request.body?.query === 'string' ? request.body.query.trim() : ''
  const limit = typeof request.body?.limit === 'number' ? request.body.limit : 4

  if (!query) {
    response.status(400).json({ ok: false, message: 'query is required' })
    return
  }

  const hits = await searchVehicles(query, limit)
  response.json({
    ok: true,
    summary: buildSearchSummary(query, hits),
    hits,
  })
}))

app.post('/api/search/sql', asyncRoute(async (request, response) => {
  const filters = typeof request.body?.filters === 'object' && request.body?.filters !== null ? request.body.filters : {}
  const limit = typeof request.body?.limit === 'number' ? request.body.limit : 24

  const hits = await searchVehiclesSql(filters, limit)
  response.json({
    ok: true,
    hits,
    filters,
  })
}))

app.post('/api/agent/turn', asyncRoute(async (request, response) => {
  const prompt = typeof request.body?.prompt === 'string' ? request.body.prompt.trim() : ''
  const inputSource = request.body?.input_source

  if (!prompt) {
    response.status(400).json({ ok: false, message: 'prompt is required' })
    return
  }

  response.json(
    await executeAgentTurn({
      prompt,
      ui_state: request.body.ui_state,
      history: Array.isArray(request.body.history) ? request.body.history : [],
      last_actions: Array.isArray(request.body.last_actions) ? request.body.last_actions : [],
      input_source:
        inputSource?.type === 'category_button' && typeof inputSource.category === 'string'
          ? { type: 'category_button', category: inputSource.category }
          : { type: 'free_text' },
    }),
  )
}))

app.use((error: unknown, request: Request, response: Response, _next: NextFunction) => {
  const status = readErrorStatus(error)
  const message = readErrorMessage(error)

  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      route: request.path,
      method: request.method,
      status,
      message,
      stack: error instanceof Error ? error.stack : undefined,
    }),
  )

  response.status(status).json({ ok: false, message })
})

app.listen(config.port, () => {
  console.log('=== Hyundai Planner Configuration ===')
  console.log(`PLANNER_PROVIDER=${config.plannerProvider}`)
  console.log(`PLANNER_MODEL=${config.plannerModel}`)
  console.log(`Hyundai API listening on http://localhost:${config.port}`)
})
