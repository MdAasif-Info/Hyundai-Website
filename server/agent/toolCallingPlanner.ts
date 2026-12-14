import type { Vehicle } from '../../src/data/hyundaiData.ts'
import { getCatalogVehicle, getCatalogVehicles } from '../catalogStore.js'
import type { AgentIntent, AgentTurnRequest, AgentTurnResponse, AgentUsage, ToolMemory, ToolName, UIAction, UIState } from '../../shared/agent.js'
import type { VehicleSpecKey } from '../../shared/vehicleSpecs.js'
import { getConfig } from '../config.js'
import { estimateModelCostUsd } from '../config/modelPricing.js'
import { finalizeAgentTurnResponse } from './finalizeTurnResponse.js'
import { getAvailableTools, getVisibleComponentCapabilities } from './registry.js'
import { repairUiAction, validateUiAction } from './validation.js'
import { searchOffersSql, searchVehicles as searchSemanticVehicles, searchVehiclesSql, type OfferSearchHit } from '../storage.js'
import { describeOffer } from '../../shared/offers.js'
import { buildOfferSuggestions, uniqueVehicleIds, type OfferQuery } from './offers.js'
import { getPlannerToolSchemas } from '../planner/toolSchemas.js'
import { buildPlannerSystemPrompt } from '../prompts/plannerPrompt.js'
import { rerankCandidateIds } from '../retrieval/candidateReranker.js'
import { buildFollowUpSuggestions, resolveSuggestionContext } from './followUpSuggestions.js'
import { initialUiState } from '../../src/lib/uiState.js'
import {
  analyzeExactVehiclePrompt,
  buildComparisonResponse,
  buildConstrainedVehicleResponse,
  buildVehicleDetailResponse,
  buildVehicleOverviewResponse,
  buildVehicleSpecResponse,
  isVehicleOverviewPrompt,
  resolveVehicleSpecQuestion,
  resolveComparisonRequest,
} from './deterministicPromptIntents.js'
import { detectCategory, detectFuel, detectPriceMax, detectSafetyFeatureQuery, isSubjectivePrompt } from './catalog.js'

type PlannerToolCallName = ToolName | 'submit_final_answer'
type PlannerUiActionToolName = UIAction['type']
type PlannerFilterState = Extract<UIAction, { type: 'update_vehicle_filters' }>['filters']
type ToolCallResult = { type: 'final'; value: FinalAnswer } | { type: 'tool'; value: unknown }
type SemanticHit = { id: string; score: number }

type OpenAIToolCall = {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

type OpenAIMessage = {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string
  tool_call_id?: string
  name?: string
  tool_calls?: OpenAIToolCall[]
}

type OpenAIResponse = {
  choices: Array<{
    message: OpenAIMessage
    finish_reason: string
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    input_tokens?: number
    output_tokens?: number
  }
}

type FinalAnswer = {
  intent: AgentIntent
  response: string
  suggestions: string[]
}

type ToolExecutionContext = {
  request: NormalizedAgentTurnRequest
  toolsCalled: string[]
  retrieval: AgentTurnResponse['retrieval']
  proposedAction: UIAction | null
  validation: AgentTurnResponse['validation']
  usage: AgentUsage
  toolMemory: ToolMemory | null
  /** Last searchOffers call this turn, used to build offer follow-up suggestions. */
  offerSearch?: { hits: OfferSearchHit[]; query: OfferQuery; singleVehicleId?: string }
}

type NormalizedAgentTurnRequest = AgentTurnRequest & { ui_state: UIState; conversation_id: string }

const FALLBACK_CONVERSATION_ID = 'ephemeral-conversation'
const resolveConversationId = (request: AgentTurnRequest) => request.conversation_id ?? FALLBACK_CONVERSATION_ID
const resolveUiState = (request: AgentTurnRequest): UIState => request.ui_state ?? initialUiState

const mergeUiActions = (current: UIAction | null, next: UIAction): UIAction => {
  if (current?.type === 'update_vehicle_filters' && next.type === 'highlight_vehicle') {
    if (current.filters.ids && !current.filters.ids.includes(next.id)) {
      return current
    }

    return {
      ...current,
      highlight_vehicle_id: next.id,
    }
  }

  if (current?.type === 'highlight_vehicle' && next.type === 'update_vehicle_filters') {
    if (next.filters.ids && !next.filters.ids.includes(current.id)) {
      return next
    }

    return {
      ...next,
      highlight_vehicle_id: current.id,
    }
  }

  return next
}

const config = getConfig()
let sessionToolMemory: ToolMemory | null = null

const buildValidation = (status: AgentTurnResponse['validation']['status'], errors: string[], retries: number) => ({
  status,
  errors,
  retries,
})

const buildDeterministicResponse = ({
  prompt,
  conversationId,
  availableActions,
  componentCapabilities,
  uiState,
  intent,
  uiAction,
  response,
  highlightedSpecs,
  vehiclesForSuggestions,
  suggestionCategory,
  suggestionFilters,
  retrievalIds,
}: {
  prompt: string
  conversationId: string
  availableActions: ToolName[]
  componentCapabilities: ReturnType<typeof getVisibleComponentCapabilities>
  uiState: UIState
  intent: AgentIntent
  uiAction: UIAction
  response: string
  highlightedSpecs?: VehicleSpecKey[]
  vehiclesForSuggestions: Vehicle[]
  suggestionCategory?: string
  suggestionFilters?: PlannerFilterState
  retrievalIds: string[]
}): AgentTurnResponse => {
  const result = finalizeAgentTurnResponse(uiState, {
    ok: true,
    conversation_id: conversationId,
    intent,
    ui_action: uiAction,
    response,
    highlighted_specs: highlightedSpecs,
    suggestions: buildFollowUpSuggestions({
      category: suggestionCategory,
      filters: suggestionFilters,
      vehicles: vehiclesForSuggestions,
    }),
    usage: {
      planner: 'openai',
      input_tokens: null,
      output_tokens: null,
      estimated_cost_usd: null,
    },
    tools_called: [],
    retrieval: {
      sql_vehicle_ids: retrievalIds,
      semantic_vehicle_ids: [],
    },
    validation: buildValidation('passed', [], 0),
  })

  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      planner: 'openai',
      prompt,
      intent: result.intent,
      tools_called: result.tools_called,
      retrieval: result.retrieval,
      ui_action: result.ui_action,
      validation: result.validation,
      response: result.response,
      usage: result.usage,
      tool_memory: sessionToolMemory,
      available_actions: availableActions,
      component_capabilities: componentCapabilities,
      deterministic_preflight: true,
    }),
  )

  return result
}

const parseArguments = (value: string) => JSON.parse(value) as Record<string, unknown>
const readString = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback)
const readNumber = (value: unknown, fallback: number) => (typeof value === 'number' ? value : fallback)
const readOptionalNumber = (value: unknown) => (typeof value === 'number' ? value : null)
const readStringArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const accumulateUsage = (usage: NonNullable<OpenAIResponse['usage']> | undefined, current: AgentUsage) => {
  const inputTokens = readOptionalNumber(usage?.prompt_tokens) ?? readOptionalNumber(usage?.input_tokens)
  const outputTokens = readOptionalNumber(usage?.completion_tokens) ?? readOptionalNumber(usage?.output_tokens)

  return {
    planner: current.planner,
    input_tokens: inputTokens === null ? current.input_tokens : (current.input_tokens ?? 0) + inputTokens,
    output_tokens: outputTokens === null ? current.output_tokens : (current.output_tokens ?? 0) + outputTokens,
    estimated_cost_usd: null,
  } satisfies AgentUsage
}

const buildPlannerUpstreamError = (message: string, cause?: unknown) => {
  const error = new Error(message, cause === undefined ? undefined : { cause })
  error.name = 'PlannerUpstreamError'
  return error
}

const readCurrentVehicleSetIds = (request: AgentTurnRequest) => request.ui_state?.active_filters.ids ?? []

const preserveCurrentVehicleSet = (filters: PlannerFilterState, request: AgentTurnRequest): PlannerFilterState => {
  const currentVehicleSetIds = readCurrentVehicleSetIds(request)
  if (!isSubjectivePrompt(request.prompt) || currentVehicleSetIds.length === 0 || filters.ids) {
    return filters
  }

  return {
    ...filters,
    ids: currentVehicleSetIds,
  }
}

const hasOwnValues = (filters: PlannerFilterState) =>
  filters.body_style !== undefined ||
  filters.fuel !== undefined ||
  filters.price_max !== undefined ||
  filters.feature_query !== undefined ||
  filters.seats_min !== undefined ||
  filters.seats_max !== undefined ||
  filters.drivetrain !== undefined ||
  (filters.ids !== undefined && filters.ids.length > 0)

const readSearchVehicleFilters = (args: Record<string, unknown>): PlannerFilterState => {
  const bodyStyle = readString(args.body_style)
  const fuel = readString(args.fuel)
  const ids = readStringArray(args.ids)
  const priceMax = typeof args.price_max === 'number' ? args.price_max : undefined
  const featureQuery = readString(args.feature_query)
  const seatsMin = typeof args.seats_min === 'number' && Number.isInteger(args.seats_min) ? args.seats_min : undefined
  const seatsMax = typeof args.seats_max === 'number' && Number.isInteger(args.seats_max) ? args.seats_max : undefined
  const drivetrain = readString(args.drivetrain)

  return {
    ...(bodyStyle ? { body_style: bodyStyle } : {}),
    ...(fuel === 'Gas' || fuel === 'Hybrid' || fuel === 'Electric' ? { fuel } : {}),
    ...(priceMax !== undefined ? { price_max: priceMax } : {}),
    ...(featureQuery ? { feature_query: featureQuery } : {}),
    ...(seatsMin !== undefined ? { seats_min: seatsMin } : {}),
    ...(seatsMax !== undefined ? { seats_max: seatsMax } : {}),
    ...(drivetrain === 'AWD' || drivetrain === 'FWD' || drivetrain === 'RWD' ? { drivetrain } : {}),
    ...(ids.length > 0 ? { ids } : {}),
  }
}

const buildAction = (name: PlannerUiActionToolName, args: Record<string, unknown>): UIAction => {
  switch (name) {
    case 'navigate':
      return { type: 'navigate', url: readString(args.url) }
    case 'update_vehicle_filters':
      return {
        type: 'update_vehicle_filters',
        filters: (args.filters ?? {}) as PlannerFilterState,
        ...(typeof args.highlight_vehicle_id === 'string' ? { highlight_vehicle_id: args.highlight_vehicle_id } : {}),
      }
    case 'compare_vehicles':
      return { type: 'compare_vehicles', vehicle_ids: readStringArray(args.vehicle_ids) }
    case 'open_modal':
      return { type: 'open_modal', name: readString(args.name) }
    case 'scroll_to_component':
      return { type: 'scroll_to_component', id: readString(args.id) }
    case 'highlight_vehicle':
      return { type: 'highlight_vehicle', id: readString(args.id) }
    case 'search_vehicle':
      return { type: 'search_vehicle', query: readString(args.query) }
    case 'clear_filters':
      return { type: 'clear_filters' }
    case 'sort_vehicles':
      return { type: 'sort_vehicles', option: readString(args.option, 'featured') }
  }
}

const writeSessionToolMemory = (toolMemory: ToolMemory, context: ToolExecutionContext) => {
  sessionToolMemory = toolMemory
  context.toolMemory = toolMemory
}

const maybeUseCachedVehicleIds = (filters: PlannerFilterState, context: ToolExecutionContext) => {
  const cachedIds = context.toolMemory?.tool === 'searchVehicles' ? context.toolMemory.resultIds : []
  if (cachedIds.length === 0 || hasOwnValues(filters)) {
    return null
  }

  context.retrieval.sql_vehicle_ids = cachedIds
  return {
    ok: true,
    cached: true,
    resultIds: cachedIds,
  }
}

const executeUiActionProposal = (
  toolName: PlannerUiActionToolName,
  args: Record<string, unknown>,
  context: ToolExecutionContext,
) => {
  const proposedAction = buildAction(toolName, args)
  const constrainedAction =
    proposedAction.type === 'update_vehicle_filters'
      ? {
          ...proposedAction,
          filters: preserveCurrentVehicleSet(proposedAction.filters, context.request),
        }
      : proposedAction
  const validation = validateUiAction(constrainedAction, context.request.ui_state)
  if (validation.status === 'passed') {
    context.proposedAction = mergeUiActions(context.proposedAction, constrainedAction)
    context.validation = validation
    return { ok: true, proposed_action: context.proposedAction, validation }
  }

  const repaired = repairUiAction(constrainedAction, context.request.ui_state)
  if (repaired) {
    const repairedValidation = validateUiAction(repaired, context.request.ui_state)
    if (repairedValidation.status === 'passed') {
      context.proposedAction = mergeUiActions(context.proposedAction, repaired)
      context.validation = buildValidation('retried', validation.errors, 1)
      return {
        ok: true,
        proposed_action: context.proposedAction,
        validation: context.validation,
      }
    }
  }

  context.validation = buildValidation('failed', validation.errors, repaired ? 1 : 0)
  return { ok: false, errors: validation.errors, validation: context.validation }
}

const executeVehicleSearch = async (args: Record<string, unknown>, context: ToolExecutionContext) => {
  const filters = preserveCurrentVehicleSet(readSearchVehicleFilters(args), context.request)
  const cached = maybeUseCachedVehicleIds(filters, context)
  if (cached) {
    return cached
  }

  const hits = await searchVehiclesSql(filters, readNumber(args.limit, 24))
  const resultIds = hits.map((hit) => hit.id)
  context.retrieval.sql_vehicle_ids = resultIds
  writeSessionToolMemory({ tool: 'searchVehicles', resultIds }, context)

  return {
    ok: true,
    hits,
    resultIds,
  }
}

const mapSemanticHits = (hits: Array<{ id: string; score: number }>): SemanticHit[] =>
  hits.map((hit) => ({ id: hit.id, score: hit.score }))

const executeKnowledgeSearch = async (args: Record<string, unknown>, context: ToolExecutionContext) => {
  const query = readString(args.query)
  const explicitCandidateIds = readStringArray(args.candidate_vehicle_ids)
  const cachedCandidateIds = context.toolMemory?.tool === 'searchVehicles' ? context.toolMemory.resultIds : []
  const currentVehicleSetIds = readCurrentVehicleSetIds(context.request)
  const candidateIds = explicitCandidateIds.length > 0
    ? explicitCandidateIds
    : cachedCandidateIds.length > 0
      ? cachedCandidateIds
      : isSubjectivePrompt(context.request.prompt) && currentVehicleSetIds.length > 0
        ? currentVehicleSetIds
        : []
  const requestedLimit = readNumber(args.limit, 4)
  const semanticLimit = candidateIds.length > 0 ? getCatalogVehicles().length : requestedLimit
  const hits = await searchSemanticVehicles(query, semanticLimit)
  const semanticResults = mapSemanticHits(hits)

  if (candidateIds.length > 0) {
    const rankedIds = rerankCandidateIds(candidateIds, semanticResults)
    const filteredHits = rankedIds
      .map((id) => hits.find((hit) => hit.id === id))
      .filter((hit): hit is (typeof hits)[number] => Boolean(hit))

    context.retrieval.semantic_vehicle_ids = filteredHits.map((hit) => hit.id)
    writeSessionToolMemory({ tool: 'searchKnowledge', resultIds: context.retrieval.semantic_vehicle_ids }, context)

    return {
      ok: true,
      candidate_vehicle_ids: candidateIds,
      hits: filteredHits,
      resultIds: context.retrieval.semantic_vehicle_ids,
    }
  }

  const trimmedHits = hits.slice(0, requestedLimit)
  context.retrieval.semantic_vehicle_ids = trimmedHits.map((hit) => hit.id)
  writeSessionToolMemory({ tool: 'searchKnowledge', resultIds: context.retrieval.semantic_vehicle_ids }, context)

  return {
    ok: true,
    hits: trimmedHits,
    resultIds: context.retrieval.semantic_vehicle_ids,
  }
}

const offerTypes = new Set(['lease', 'finance', 'cash', 'special_program'])
const offerRanks = new Set(['max_savings', 'lowest_payment', 'lowest_apr'])

const executeOfferSearch = async (args: Record<string, unknown>, context: ToolExecutionContext) => {
  const offerType = readString(args.offer_type)
  const readOptionalNumber = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
  const vehicleIdArgs = readStringArray(args.vehicle_ids)
  const query: OfferQuery = {
    offerType: offerTypes.has(offerType) ? (offerType as OfferQuery['offerType']) : undefined,
    aprMax: readOptionalNumber(args.apr_max),
    termMonths: readOptionalNumber(args.term_months),
    monthlyMax: readOptionalNumber(args.monthly_payment_max),
    rank: offerRanks.has(readString(args.rank)) ? (readString(args.rank) as OfferQuery['rank']) : undefined,
  }
  const hits = await searchOffersSql({
    vehicle_ids: vehicleIdArgs,
    body_style: readString(args.body_style) || undefined,
    offer_type: query.offerType,
    apr_max: query.aprMax,
    term_months: query.termMonths,
    monthly_max: query.monthlyMax,
    limit: readNumber(args.limit, 20),
  })
  const vehicleIds = uniqueVehicleIds(hits)
  context.retrieval.sql_vehicle_ids = vehicleIds
  context.offerSearch = { hits, query, singleVehicleId: vehicleIdArgs.length === 1 ? vehicleIdArgs[0] : undefined }

  return {
    ok: true,
    // Best deal first: use vehicle_ids[0] as highlight_vehicle_id when the user asked for the best/biggest/lowest.
    vehicle_ids: vehicleIds,
    offers: hits.map((hit) => ({
      vehicle_id: hit.vehicleId,
      model: hit.model,
      model_year: hit.modelYear,
      variant: hit.variant,
      offer_type: hit.offerType,
      summary: describeOffer(hit),
      valid_to: hit.validTo,
      region: hit.region,
    })),
  }
}

const executeTool = async (call: OpenAIToolCall, context: ToolExecutionContext): Promise<ToolCallResult> => {
  const name = call.function.name as PlannerToolCallName
  const args = parseArguments(call.function.arguments)

  if (name === 'submit_final_answer') {
    const suggestionContext = resolveSuggestionContext({
      uiAction: context.proposedAction,
      retrieval: context.retrieval,
      currentFilters: context.request.ui_state.active_filters,
      detectedCategory: (args.intent as AgentIntent | undefined)?.filters?.body_style,
    })
    const suggestions = context.offerSearch
      ? buildOfferSuggestions(context.offerSearch.hits, context.offerSearch.query, context.offerSearch.singleVehicleId)
      : []
    return {
      type: 'final',
      value: {
        intent: args.intent as AgentIntent,
        response: readString(args.response),
        suggestions: suggestions.length >= 2 ? suggestions : buildFollowUpSuggestions(suggestionContext),
      },
    }
  }

  context.toolsCalled.push(name)

  if (name === 'searchVehicles') {
    return { type: 'tool', value: await executeVehicleSearch(args, context) }
  }

  if (name === 'searchKnowledge') {
    return { type: 'tool', value: await executeKnowledgeSearch(args, context) }
  }

  if (name === 'searchOffers') {
    return { type: 'tool', value: await executeOfferSearch(args, context) }
  }

  return { type: 'tool', value: executeUiActionProposal(name, args, context) }
}

const createCompletion = async (messages: OpenAIMessage[], availableActions: ToolName[]) => {
  if (!config.openAiApiKey) {
    throw new Error('OPENAI_API_KEY is required for PLANNER_PROVIDER=openai')
  }

  let response: Response
  try {
    response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openAiApiKey}`,
      },
      body: JSON.stringify({
        model: config.plannerModel,
        temperature: 0,
        messages,
        tools: getPlannerToolSchemas(availableActions),
        tool_choice: 'auto',
      }),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    throw buildPlannerUpstreamError(`Planner upstream request failed: ${message}`, error)
  }

  if (!response.ok) {
    const body = await response.text()
    throw buildPlannerUpstreamError(`Planner upstream request failed: ${response.status} ${body}`)
  }

  return (await response.json()) as OpenAIResponse
}

const appendToolOutputs = async (
  message: OpenAIMessage,
  messages: OpenAIMessage[],
  executionContext: ToolExecutionContext,
) => {
  let finalAnswer: FinalAnswer | null = null

  if (!message.tool_calls || message.tool_calls.length === 0) {
    return finalAnswer
  }

  for (const call of message.tool_calls) {
    const result = await executeTool(call, executionContext)
    if (result.type === 'final') {
      finalAnswer = result.value
      break
    }

    messages.push({
      role: 'tool',
      tool_call_id: call.id,
      name: call.function.name,
      content: JSON.stringify(result.value),
    })
  }

  return finalAnswer
}

const buildFeatureVehicleListResponse = (featureName: string, matchingVehicles: Vehicle[]) => {
  const heading = `The following Hyundai models are available with ${featureName}:`
  const lines = matchingVehicles.map((vehicle) => `- ${vehicle.year} ${vehicle.model}`)
  return [heading, ...lines].join('\n\n')
}

export const executeToolCallingAgentTurn = async (request: AgentTurnRequest): Promise<AgentTurnResponse> => {
  const uiState = resolveUiState(request)
  const normalizedRequest: NormalizedAgentTurnRequest = {
    ...request,
    conversation_id: resolveConversationId(request),
    ui_state: uiState,
  }
  const prompt = request.prompt.trim()
  const availableActions = getAvailableTools(uiState).filter(
    (tool): tool is ToolName => tool !== 'searchVehicles' && tool !== 'searchKnowledge' && tool !== 'searchOffers',
  )
  const componentCapabilities = getVisibleComponentCapabilities(uiState)

  const exactVehicleAnalysis = analyzeExactVehiclePrompt(prompt, request.input_source)

  // Comparisons first, so "compare X and Y drivetrain" opens the comparison with that row highlighted.
  const comparison = resolveComparisonRequest(prompt, uiState, getCatalogVehicle)
  if (comparison && availableActions.includes('compare_vehicles')) {
    const vehicleIds = comparison.vehicles.map((vehicle) => vehicle.id)
    return buildDeterministicResponse({
      prompt,
      conversationId: normalizedRequest.conversation_id,
      availableActions,
      componentCapabilities,
      uiState,
      intent: { type: 'compare_vehicles', vehicle_ids: vehicleIds },
      uiAction: { type: 'compare_vehicles', vehicle_ids: vehicleIds },
      response: buildComparisonResponse(comparison),
      highlightedSpecs: comparison.highlightedSpecs.length > 0 ? comparison.highlightedSpecs : undefined,
      vehiclesForSuggestions: comparison.vehicles,
      retrievalIds: vehicleIds,
    })
  }

  const specQuestion = resolveVehicleSpecQuestion(prompt, exactVehicleAnalysis.vehicleMatches)

  if (specQuestion && availableActions.includes('update_vehicle_filters')) {
    const vehicleIds = specQuestion.matchedVehicles.map((vehicle) => vehicle.id)
    return buildDeterministicResponse({
      prompt,
      conversationId: normalizedRequest.conversation_id,
      availableActions,
      componentCapabilities,
      uiState,
      intent: {
        type: 'answer_question',
        query: prompt,
        vehicle_ids: vehicleIds,
      },
      uiAction: { type: 'update_vehicle_filters', filters: { ids: vehicleIds } },
      response: buildVehicleSpecResponse(specQuestion.matchedVehicles, specQuestion.highlightedSpecs),
      highlightedSpecs: specQuestion.highlightedSpecs,
      vehiclesForSuggestions: specQuestion.matchedVehicles,
      suggestionCategory: specQuestion.matchedVehicles[0]?.category,
      suggestionFilters: { ids: vehicleIds },
      retrievalIds: vehicleIds,
    })
  }

  if (exactVehicleAnalysis.singleVehicleMatch) {
    const vehicle = exactVehicleAnalysis.singleVehicleMatch

    if (exactVehicleAnalysis.futureVehiclesRoute) {
      const filters = { body_style: 'Future Vehicles' as const }
      const uiAction = availableActions.includes('navigate')
        ? ({ type: 'navigate', url: exactVehicleAnalysis.futureVehiclesRoute } as const)
        : ({ type: 'update_vehicle_filters', filters } as const)

      return buildDeterministicResponse({
        prompt,
        conversationId: normalizedRequest.conversation_id,
        availableActions,
        componentCapabilities,
        uiState,
        intent:
          uiAction.type === 'navigate'
            ? { type: 'find_vehicles', filters, route: exactVehicleAnalysis.futureVehiclesRoute }
            : { type: 'find_vehicles', filters },
        uiAction,
        response: 'Showing Hyundai Future Vehicles.',
        vehiclesForSuggestions: [vehicle],
        suggestionCategory: 'Future Vehicles',
        suggestionFilters: filters,
        retrievalIds: [vehicle.id],
      })
    }

    if (exactVehicleAnalysis.constrainedFilters && availableActions.includes('update_vehicle_filters')) {
      return buildDeterministicResponse({
        prompt,
        conversationId: normalizedRequest.conversation_id,
        availableActions,
        componentCapabilities,
        uiState,
        intent: {
          type: 'find_vehicles',
          filters: exactVehicleAnalysis.constrainedFilters,
          vehicle_ids: [vehicle.id],
        },
        uiAction: { type: 'update_vehicle_filters', filters: exactVehicleAnalysis.constrainedFilters },
        response: buildConstrainedVehicleResponse(vehicle, exactVehicleAnalysis.constrainedFilters),
        vehiclesForSuggestions: [vehicle],
        suggestionCategory: exactVehicleAnalysis.constrainedFilters.body_style ?? vehicle.category,
        suggestionFilters: exactVehicleAnalysis.constrainedFilters,
        retrievalIds: [vehicle.id],
      })
    }

    if (isVehicleOverviewPrompt(prompt, vehicle) && availableActions.includes('update_vehicle_filters')) {
      return buildDeterministicResponse({
        prompt,
        conversationId: normalizedRequest.conversation_id,
        availableActions,
        componentCapabilities,
        uiState,
        intent: {
          type: 'answer_question',
          query: prompt,
          vehicle_ids: [vehicle.id],
        },
        uiAction: { type: 'update_vehicle_filters', filters: { ids: [vehicle.id] } },
        response: buildVehicleOverviewResponse(vehicle),
        vehiclesForSuggestions: [vehicle],
        suggestionCategory: vehicle.category,
        suggestionFilters: { ids: [vehicle.id] },
        retrievalIds: [vehicle.id],
      })
    }

    if (exactVehicleAnalysis.shouldNavigateToDetail && availableActions.includes('navigate')) {
      return buildDeterministicResponse({
        prompt,
        conversationId: normalizedRequest.conversation_id,
        availableActions,
        componentCapabilities,
        uiState,
        intent: { type: 'view_vehicle_detail', vehicle_ids: [vehicle.id], route: `/vehicles/${vehicle.id}` },
        uiAction: { type: 'navigate', url: `/vehicles/${vehicle.id}` },
        response: buildVehicleDetailResponse(vehicle),
        vehiclesForSuggestions: [vehicle],
        suggestionCategory: vehicle.category,
        retrievalIds: [vehicle.id],
      })
    }
  }

  const safetyFeatureQuery = detectSafetyFeatureQuery(prompt)
  if (safetyFeatureQuery) {
    const detectedCategory = detectCategory(prompt)
    const detectedFuel = detectFuel(prompt)
    const detectedPriceMax = detectPriceMax(prompt)
    const featureFilters = {
      ...(detectedCategory ? { body_style: detectedCategory } : {}),
      ...(detectedFuel ? { fuel: detectedFuel } : {}),
      ...(detectedPriceMax !== undefined ? { price_max: detectedPriceMax } : {}),
      feature_query: safetyFeatureQuery,
    }
    const featureHits = await searchVehiclesSql(featureFilters, 24)
    const featureVehicleIds = featureHits.map((vehicle) => vehicle.id)

    if (featureVehicleIds.length > 0) {
      return buildDeterministicResponse({
        prompt,
        conversationId: normalizedRequest.conversation_id,
        availableActions,
        componentCapabilities,
        uiState,
        intent: {
          type: 'answer_question',
          query: `vehicles with ${safetyFeatureQuery}`,
          filters: featureFilters,
          vehicle_ids: featureVehicleIds,
        },
        uiAction: { type: 'update_vehicle_filters', filters: { ids: featureVehicleIds } },
        response: buildFeatureVehicleListResponse(safetyFeatureQuery, featureHits),
        vehiclesForSuggestions: featureHits,
        suggestionCategory: detectedCategory,
        suggestionFilters: { ids: featureVehicleIds },
        retrievalIds: featureVehicleIds,
      })
    }
  }

  const toolsCalled: string[] = []
  const retrieval = { sql_vehicle_ids: [] as string[], semantic_vehicle_ids: [] as string[] }
  const executionContext: ToolExecutionContext = {
    request: normalizedRequest,
    toolsCalled,
    retrieval,
    proposedAction: null,
    validation: buildValidation('passed', [], 0),
    usage: {
      planner: 'openai',
      input_tokens: null,
      output_tokens: null,
      estimated_cost_usd: null,
    },
    toolMemory: sessionToolMemory,
  }

  const messages: OpenAIMessage[] = [
    {
      role: 'system',
      content: buildPlannerSystemPrompt({
        uiState,
        toolMemory: sessionToolMemory,
        availableActions,
        inputSource: normalizedRequest.input_source,
      }),
    },
    { role: 'user', content: prompt },
  ]

  let finalAnswer: FinalAnswer | null = null

  for (let step = 0; step < config.plannerMaxIterations; step += 1) {
    const completion = await createCompletion(messages, availableActions)
    executionContext.usage = accumulateUsage(completion.usage, executionContext.usage)
    const message = completion.choices[0]?.message
    if (!message) {
      throw new Error('Planner response did not include a message')
    }

    messages.push(message)
    finalAnswer = await appendToolOutputs(message, messages, executionContext)

    if (finalAnswer) {
      break
    }
  }

  if (!finalAnswer) {
    throw new Error('Planner did not produce a final answer within the configured tool loop limit')
  }

  executionContext.usage = {
    ...executionContext.usage,
    estimated_cost_usd: estimateModelCostUsd(
      config.plannerModel,
      executionContext.usage.input_tokens,
      executionContext.usage.output_tokens,
    ),
  }

  const result = finalizeAgentTurnResponse(uiState, {
    ok: true,
    conversation_id: normalizedRequest.conversation_id,
    intent: finalAnswer.intent,
    ui_action: executionContext.proposedAction,
    response: finalAnswer.response,
    suggestions: finalAnswer.suggestions,
    usage: executionContext.usage,
    tools_called: toolsCalled,
    retrieval,
    validation: executionContext.validation,
  })

  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      planner: 'openai',
      prompt,
      intent: result.intent,
      tools_called: result.tools_called,
      retrieval: result.retrieval,
      ui_action: result.ui_action,
      validation: result.validation,
      response: result.response,
      usage: result.usage,
      tool_memory: sessionToolMemory,
      available_actions: availableActions,
      component_capabilities: componentCapabilities,
    }),
  )

  return result
}
