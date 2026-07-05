import express from 'express'
import { getConfig } from './config.js'
import { executeAgentTurn } from './agent/service.js'
import { buildSearchSummary, getHealth, ingestVehicleCatalog, searchVehicles, searchVehiclesSql } from './storage.js'

const config = getConfig()
const app = express()

app.disable('x-powered-by')

app.use(express.json())

app.get('/api/health', async (_request, response) => {
  try {
    response.json(await getHealth())
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    response.status(500).json({ ok: false, message })
  }
})

app.post('/api/admin/ingest/vehicles', async (_request, response) => {
  try {
    response.json(await ingestVehicleCatalog())
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    response.status(500).json({ ok: false, message })
  }
})

app.post('/api/search', async (request, response) => {
  const query = typeof request.body?.query === 'string' ? request.body.query.trim() : ''
  const limit = typeof request.body?.limit === 'number' ? request.body.limit : 4

  if (!query) {
    response.status(400).json({ ok: false, message: 'query is required' })
    return
  }

  try {
    const hits = await searchVehicles(query, limit)
    response.json({
      ok: true,
      summary: buildSearchSummary(query, hits),
      hits,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    response.status(500).json({ ok: false, message })
  }
})

app.post('/api/search/sql', async (request, response) => {
  const filters = typeof request.body?.filters === 'object' && request.body?.filters !== null ? request.body.filters : {}
  const limit = typeof request.body?.limit === 'number' ? request.body.limit : 24

  try {
    const hits = await searchVehiclesSql(filters, limit)
    response.json({
      ok: true,
      hits,
      filters,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    response.status(500).json({ ok: false, message })
  }
})

app.post('/api/agent/turn', async (request, response) => {
  const prompt = typeof request.body?.prompt === 'string' ? request.body.prompt.trim() : ''
  const inputSource = request.body?.input_source

  if (!prompt) {
    response.status(400).json({ ok: false, message: 'prompt is required' })
    return
  }

  try {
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
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    response.status(500).json({ ok: false, message })
  }
})

app.listen(config.port, () => {
  console.log('=== Hyundai Planner Configuration ===')
  console.log(`PLANNER_PROVIDER=${config.plannerProvider}`)
  console.log(`PLANNER_MODEL=${config.plannerModel}`)
  console.log(`Hyundai API listening on http://localhost:${config.port}`)
})
