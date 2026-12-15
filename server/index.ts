import { resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'
import cookieParser from 'cookie-parser'
import express, { type NextFunction, type Request, type Response } from 'express'
import { authRouter } from './auth/routes.js'
import { resolveIdentity } from './auth/middleware.js'
import { initialUiState, applyUiAction } from '../src/lib/uiState.js'
import type { AgentMessage, AgentTurnResponse, SessionBootstrapResponse, SyncStateResponse, UIAction, UIState } from '../shared/agent.js'
import type { SessionEvent } from '../shared/sessionEvents.js'
import { getVehicleById } from './agent/catalog.js'
import { isGuideRequest, runGuide, sanitizeGuideState, startGuide, type GuideResult } from './agent/guide.js'
import { buildSmallTalkResponse, detectSmallTalk } from './agent/smallTalk.js'
import { createVoiceRouter } from './voice/routes.js'
import { repairUiAction, validateUiAction } from './agent/validation.js'
import { ensureFreshCatalog, getCatalogStatus, getCatalogVehicles, startCatalogRefresh, toPublicVehicle } from './catalogStore.js'
import { getCachedHeroSlides, toInAppHref } from './heroSlides.js'
import type { HeroSlide, HeroSlidesResponse } from '../shared/hero.js'
import { getConfig } from './config.js'
import { executeAgentTurn } from './agent/service.js'
import {
  appendMessage,
  buildSearchSummary,
  getConversationMessages,
  getConversationState,
  findUserById,
  getHealth,
  getLatestInteractionEvent,
  getOrCreateConversation,
  ingestVehicleCatalog,
  loadActiveCatalog,
  recordInteractionEvent,
  saveGuestSessionEvents,
  searchVehicles,
  searchVehiclesSql,
  upsertConversationState,
} from './storage.js'
import { summarizeSessionEvents } from './agent/sessionSummarizer.js'

const config = getConfig()

const readHistorySeed = (value: unknown): AgentMessage[] =>
  Array.isArray(value) ? value as AgentMessage[] : []

const readLastActionsSeed = (value: unknown): UIAction[] =>
  Array.isArray(value) ? value as UIAction[] : []

const readUiStateSeed = (value: unknown): UIState =>
  value && typeof value === 'object' ? value as UIState : initialUiState

const hasUiStateSeed = (value: unknown): value is UIState =>
  Boolean(value) && typeof value === 'object'

const buildLastActions = (current: UIAction[], nextAction: UIAction | null) =>
  nextAction ? [...current.slice(-4), nextAction] : current

/** Wraps a guide step in the normal agent turn shape. The UI action is validated like any planner action. */
const buildGuideTurnResponse = (result: GuideResult, uiState: UIState, conversationId: string, prompt?: string): AgentTurnResponse => {
  const validation = validateUiAction(result.uiAction, uiState)
  const uiAction = validation.status === 'failed' ? null : result.uiAction
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      planner: 'guide',
      prompt: prompt ?? null,
      answers: result.guide.state.answers,
      question: result.guide.step?.questionId ?? 'done',
      match_count: result.guide.match_count,
      ui_action: uiAction,
      validation,
    }),
  )
  return {
    ok: true,
    conversation_id: conversationId,
    intent: { type: 'guided_search', ...(prompt ? { query: prompt } : {}), vehicle_ids: result.guide.vehicle_ids },
    ui_action: uiAction,
    response: result.response,
    suggestions: result.suggestions,
    usage: null,
    tools_called: ['guide'],
    retrieval: { sql_vehicle_ids: result.guide.vehicle_ids, semantic_vehicle_ids: [] },
    validation,
    guide: result.guide,
  }
}

const resolveRequestIdentity = (request: Request) => {
  if (request.userId) {
    return { userId: request.userId }
  }

  if (request.guestSessionId) {
    return { guestSessionId: request.guestSessionId }
  }

  return null
}

const readBootstrapAction = (event: { eventType: string; payload: Record<string, unknown> } | null): UIAction | null => {
  if (!event) {
    return null
  }

  const payloadType = typeof event.payload.type === 'string' ? event.payload.type : undefined
  if (payloadType) {
    return event.payload as unknown as UIAction
  }

  return { type: event.eventType, ...event.payload } as UIAction
}

const buildVehicleResumeGreeting = (vehicleId: string | null | undefined) => {
  if (!vehicleId) {
    return 'Looks like you were exploring Hyundai vehicles - want to continue where you left off, or explore something else?'
  }

  const vehicle = getVehicleById(vehicleId)
  return vehicle
    ? `Looks like you were checking out the ${vehicle.model} - want to continue with that, or explore something else?`
    : 'Looks like you were exploring Hyundai vehicles - want to continue where you left off, or explore something else?'
}

const buildComparisonResumeGreeting = (vehicleIds: string[]) => {
  const matchedVehicles = vehicleIds.map((vehicleId) => getVehicleById(vehicleId)).filter(Boolean)
  if (matchedVehicles.length >= 2) {
    return `Looks like you were comparing the ${matchedVehicles[0]?.model} and ${matchedVehicles[1]?.model} - want to keep going with that?`
  }

  return 'Looks like you were comparing a few Hyundai vehicles - want to keep going with that?'
}

const buildFilterResumeGreeting = (uiAction: Extract<UIAction, { type: 'update_vehicle_filters' }>) => {
  const vehicleId = typeof uiAction.highlight_vehicle_id === 'string'
    ? uiAction.highlight_vehicle_id
    : uiAction.filters.ids?.[0]

  if (vehicleId) {
    return buildVehicleResumeGreeting(vehicleId)
  }

  if (uiAction.filters.body_style) {
    return `Looks like you were browsing Hyundai ${uiAction.filters.body_style} - want to keep exploring those, or switch it up?`
  }

  return 'Looks like you were refining the vehicle list - want to continue from there?'
}

const buildResumeGreeting = (uiAction: UIAction | null) => {
  if (!uiAction) {
    return undefined
  }

  if (uiAction.type === 'highlight_vehicle') {
    return buildVehicleResumeGreeting(uiAction.id)
  }

  if (uiAction.type === 'compare_vehicles') {
    return buildComparisonResumeGreeting(uiAction.vehicle_ids)
  }

  if (uiAction.type === 'open_modal' && uiAction.name === 'comparison') {
    return 'Looks like you were comparing a few Hyundai vehicles - want to keep going with that?'
  }

  if (uiAction.type === 'update_vehicle_filters') {
    return buildFilterResumeGreeting(uiAction)
  }

  return undefined
}

const replaceLastAction = (lastActions: UIAction[], uiAction: UIAction) => {
  if (lastActions.length === 0) {
    return [uiAction]
  }

  return [...lastActions.slice(0, -1), uiAction]
}

export const createApp = () => {
  const app = express()

  app.disable('x-powered-by')

  app.use(cookieParser())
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
      let status: unknown
      if ('status' in error) {
        status = error.status
      } else if ('statusCode' in error) {
        status = error.statusCode
      }

      if (typeof status === 'number' && status >= 400 && status < 600) {
        return status
      }
    }

    return 500
  }

  app.get('/api/health', asyncRoute(async (_request, response) => {
    response.json(await getHealth())
  }))

  // Read-only catalog for the browser. The database is only ever accessed here on
  // the server; the response contains vehicle data only (no connection details).
  app.get('/api/catalog/vehicles', asyncRoute(async (_request, response) => {
    await ensureFreshCatalog(loadActiveCatalog)
    const status = getCatalogStatus()
    // Only cache real database data; a fallback response must not pin browsers to stale data.
    response.set('Cache-Control', status.source === 'database' ? 'public, max-age=300' : 'no-store')
    response.json({
      source: status.source,
      loadedAt: status.loadedAt,
      vehicles: getCatalogVehicles().map(toPublicVehicle),
    })
  }))

  // Homepage hero slides scraped daily. An empty list tells the client to use its built-in hero.
  app.get('/api/home/hero', asyncRoute(async (_request, response) => {
    let slides: HeroSlide[] = []
    try {
      slides = await getCachedHeroSlides()
    } catch (error) {
      console.warn(JSON.stringify({ timestamp: new Date().toISOString(), scope: 'api.home.hero', message: readErrorMessage(error) }))
    }
    await ensureFreshCatalog(loadActiveCatalog)
    const body: HeroSlidesResponse = {
      source: slides.length > 0 ? 'database' : 'none',
      slides: slides.map((slide) => ({ ...slide, ctaHref: toInAppHref(slide.ctaHref, getCatalogVehicles()) })),
    }
    response.set('Cache-Control', slides.length > 0 ? 'public, max-age=300' : 'no-store')
    response.json(body)
  }))

  app.use('/api/auth', authRouter)
  app.use('/api/voice', createVoiceRouter())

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

  app.post('/api/agent/turn', resolveIdentity, asyncRoute(async (request, response) => {
    const prompt = typeof request.body?.prompt === 'string' ? request.body.prompt.trim() : ''
    const inputSource = request.body?.input_source
    const clientConversationId = typeof request.body?.conversation_id === 'string' ? request.body.conversation_id : undefined

    if (!prompt) {
      response.status(400).json({ ok: false, message: 'prompt is required' })
      return
    }

    const identity = resolveRequestIdentity(request)

    if (!identity) {
      response.status(500).json({ ok: false, message: 'request identity was not resolved' })
      return
    }

    const conversation = await getOrCreateConversation(identity)
    if (clientConversationId && clientConversationId !== conversation.id) {
      console.warn(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          route: '/api/agent/turn',
          warning: 'conversation_id_mismatch',
          clientConversationId,
          resolvedConversationId: conversation.id,
        }),
      )
    }

    const persistedMessages = await getConversationMessages(conversation.id)
    const persistedState = await getConversationState(conversation.id)
    const requestHistory = readHistorySeed(request.body?.history)
    const requestLastActions = readLastActionsSeed(request.body?.last_actions)
    const requestUiStateProvided = hasUiStateSeed(request.body?.ui_state)
    const requestLastActionsProvided = Array.isArray(request.body?.last_actions)
    let plannerHistory: AgentMessage[] = []
    if (persistedMessages.length > 0) {
      plannerHistory = persistedMessages.map((message) => ({ role: message.sender, content: message.content }))
    } else if (requestHistory.length > 0) {
      plannerHistory = requestHistory
    }
    const plannerUiState = requestUiStateProvided
      ? readUiStateSeed(request.body?.ui_state)
      : (persistedState?.uiState as UIState | undefined ?? initialUiState)
    const plannerLastActions = requestLastActionsProvided
      ? requestLastActions
      : (persistedState?.lastActions as UIAction[] | undefined ?? [])

    const agentRequest = {
      prompt,
      conversation_id: conversation.id,
      ui_state: plannerUiState,
      history: plannerHistory,
      last_actions: plannerLastActions,
      input_source:
        inputSource?.type === 'category_button' && typeof inputSource.category === 'string'
          ? { type: 'category_button' as const, category: inputSource.category }
          : { type: 'free_text' as const },
    }
    // "Guide me…" prompts start the guided quick-questions flow instead of a planner turn,
    // and pure small talk ("hi", "thanks") gets a conversational reply without vehicles.
    const smallTalk = agentRequest.input_source.type === 'free_text' ? detectSmallTalk(prompt) : null
    let plannerResponse: AgentTurnResponse
    if (isGuideRequest(prompt) && agentRequest.input_source.type === 'free_text') {
      plannerResponse = buildGuideTurnResponse(startGuide(prompt), plannerUiState, conversation.id, prompt)
    } else if (smallTalk) {
      plannerResponse = buildSmallTalkResponse(smallTalk, prompt, conversation.id)
      console.log(JSON.stringify({ timestamp: new Date().toISOString(), planner: 'small_talk', prompt, kind: smallTalk, ui_action: null }))
    } else {
      plannerResponse = await executeAgentTurn(agentRequest)
    }

    const resultingUiState = applyUiAction(plannerUiState, plannerResponse.ui_action)
    const resultingLastActions = buildLastActions(plannerLastActions, plannerResponse.ui_action)

    await appendMessage(conversation.id, 'user', prompt)
    await appendMessage(conversation.id, 'assistant', plannerResponse.response)
    if (plannerResponse.ui_action) {
      await recordInteractionEvent(conversation.id, plannerResponse.ui_action.type, plannerResponse.ui_action)
    }
    await upsertConversationState(conversation.id, resultingUiState, resultingLastActions)

    response.json({
      ...plannerResponse,
      conversation_id: conversation.id,
    })
  }))

  app.post('/api/agent/guide', resolveIdentity, asyncRoute(async (request, response) => {
    const identity = resolveRequestIdentity(request)
    if (!identity) {
      response.status(500).json({ ok: false, message: 'request identity was not resolved' })
      return
    }

    const state = sanitizeGuideState(request.body?.state)
    if (!state) {
      response.status(400).json({ ok: false, message: 'state is required' })
      return
    }

    const conversation = await getOrCreateConversation(identity)
    const persistedState = await getConversationState(conversation.id)
    const uiState = hasUiStateSeed(request.body?.ui_state)
      ? readUiStateSeed(request.body?.ui_state)
      : (persistedState?.uiState as UIState | undefined ?? initialUiState)
    const lastActions = Array.isArray(request.body?.last_actions)
      ? readLastActionsSeed(request.body?.last_actions)
      : (persistedState?.lastActions as UIAction[] | undefined ?? [])

    const guideResponse = buildGuideTurnResponse(runGuide(state), uiState, conversation.id)
    if (!guideResponse.guide?.step) {
      await appendMessage(conversation.id, 'assistant', guideResponse.response)
    }
    if (guideResponse.ui_action) {
      await recordInteractionEvent(conversation.id, guideResponse.ui_action.type, guideResponse.ui_action)
    }
    await upsertConversationState(
      conversation.id,
      applyUiAction(uiState, guideResponse.ui_action),
      buildLastActions(lastActions, guideResponse.ui_action),
    )

    response.json(guideResponse)
  }))

  app.post('/api/chat/sync-state', resolveIdentity, asyncRoute(async (request, response) => {
    const identity = resolveRequestIdentity(request)

    if (!identity) {
      response.status(500).json({ ok: false, message: 'request identity was not resolved' })
      return
    }

    if (!hasUiStateSeed(request.body?.ui_state) || !Array.isArray(request.body?.last_actions)) {
      response.status(400).json({ ok: false, message: 'ui_state and last_actions are required' })
      return
    }

    const clientConversationId = typeof request.body?.conversation_id === 'string' ? request.body.conversation_id : undefined
    const uiAction = request.body?.ui_action && typeof request.body.ui_action === 'object'
      ? request.body.ui_action as UIAction
      : null
    const uiState = readUiStateSeed(request.body.ui_state)
    const lastActions = readLastActionsSeed(request.body.last_actions)
    const conversation = await getOrCreateConversation(identity)

    if (clientConversationId && clientConversationId !== conversation.id) {
      console.warn(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          route: '/api/chat/sync-state',
          warning: 'conversation_id_mismatch',
          clientConversationId,
          resolvedConversationId: conversation.id,
        }),
      )
    }

    if (uiAction) {
      await recordInteractionEvent(conversation.id, uiAction.type, uiAction)
    }
    await upsertConversationState(conversation.id, uiState, lastActions)

    const payload: SyncStateResponse = {
      ok: true,
      conversation_id: conversation.id,
    }

    response.json(payload)
  }))

  app.get('/api/chat/bootstrap', resolveIdentity, asyncRoute(async (request, response) => {
    const identity = resolveRequestIdentity(request)

    if (!identity) {
      response.status(500).json({ ok: false, message: 'request identity was not resolved' })
      return
    }

    const conversation = await getOrCreateConversation(identity)
    const messages = await getConversationMessages(conversation.id)
    const state = await getConversationState(conversation.id)
    const event = await getLatestInteractionEvent(conversation.id, ['highlight_vehicle', 'update_vehicle_filters', 'compare_vehicles'])
    const authenticatedUser = request.userId ? await findUserById(request.userId) : null

    if (request.userId && !authenticatedUser) {
      response.status(500).json({ ok: false, message: 'authenticated user could not be loaded' })
      return
    }

    let uiState = state?.uiState as UIState | undefined ?? initialUiState
    let lastActions = state?.lastActions as UIAction[] | undefined ?? []
    const eventAction = readBootstrapAction(event)
    let effectiveAction = eventAction

    if (state && eventAction) {
      const validation = validateUiAction(eventAction, uiState)
      if (validation.status !== 'passed') {
        const repairedAction = repairUiAction(eventAction, uiState)
        if (repairedAction) {
          effectiveAction = repairedAction
          uiState = applyUiAction(uiState, repairedAction)
          lastActions = replaceLastAction(lastActions, repairedAction)
        }
      }
    }

    const resumeGreeting = buildResumeGreeting(effectiveAction)

    const payload: SessionBootstrapResponse = {
      ok: true,
      auth: authenticatedUser
        ? {
            kind: 'authenticated',
            user: {
              id: authenticatedUser.id,
              name: authenticatedUser.name,
              email: authenticatedUser.email,
            },
          }
        : {
            kind: 'guest',
            guest_session_id: request.guestSessionId ?? '',
          },
      conversation: {
        conversation_id: conversation.id,
        messages: messages.map((message) => ({ role: message.sender, content: message.content })),
        ui_state: uiState,
        last_actions: lastActions,
        resume_greeting: resumeGreeting ?? null,
      },
    }

    response.json(payload)
  }))

  // ─── POST /api/session/merge-guest ───────────────────────────────────────────
  // Called immediately after login/signup to merge the guest browsing session
  // into the authenticated profile and compute a resume context.
  // Requires an authenticated user (userId must be set by resolveIdentity).
  app.post('/api/session/merge-guest', resolveIdentity, asyncRoute(async (request, response) => {
    if (!request.userId) {
      response.status(401).json({ ok: false, message: 'Authentication required' })
      return
    }

    const body = request.body as {
      events?: unknown
      guest_session_id?: unknown
      last_ui_state?: unknown
      last_actions?: unknown
    }
    const events: SessionEvent[] = Array.isArray(body.events) ? (body.events as SessionEvent[]) : []
    const guestSessionId = typeof body.guest_session_id === 'string' ? body.guest_session_id : null
    const requestLastUiState = hasUiStateSeed(body.last_ui_state) ? readUiStateSeed(body.last_ui_state) : null
    const requestLastActions = Array.isArray(body.last_actions) ? readLastActionsSeed(body.last_actions) : []

    // Persist events to guest_sessions row if we have a guest session ID
    if (guestSessionId) {
      await saveGuestSessionEvents(guestSessionId, events)
    }

    const { extract, summary, withinTtl } = await summarizeSessionEvents(events)

    // Load the last-known UI state from the user's conversation (already reparented by login)
    const conversation = await getOrCreateConversation({ type: 'user', userId: request.userId })
    const stateRow = await getConversationState(conversation.id)
    const lastUiState = requestLastUiState ?? stateRow?.uiState ?? null
    const lastActions = requestLastActions.length > 0 ? requestLastActions : (stateRow?.lastActions ?? [])

    if (lastUiState) {
      await upsertConversationState(conversation.id, lastUiState, lastActions)
    }

    response.json({
      ok: true,
      resume: {
        summary,
        extract,
        lastUiState,
        lastActions,
        withinTtl,
      },
    })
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

  return app
}

export const app = createApp()

const isMainModule = process.argv[1] ? fileURLToPath(import.meta.url) === resolvePath(process.argv[1]) : false

if (isMainModule) {
  // Keep the agent's in-memory catalog in sync with what the daily scraper writes.
  startCatalogRefresh(loadActiveCatalog)
  app.listen(config.port, () => {
    console.log('=== Hyundai Planner Configuration ===')
    console.log(`PLANNER_PROVIDER=${config.plannerProvider}`)
    console.log(`PLANNER_MODEL=${config.plannerModel}`)
    console.log(`Hyundai API listening on http://localhost:${config.port}`)
  })
}
