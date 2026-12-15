import {
  UNANSWERABLE_INTENT,
  UNANSWERABLE_RESPONSE,
  type AgentTurnRequest,
  type AgentTurnResponse,
  type FilterState,
  type UIAction,
  type UIState,
} from '../../shared/agent.js'
import type { VehicleSpecKey } from '../../shared/vehicleSpecs.js'
import {
  detectCategory,
  detectDrivetrain,
  detectFuel,
  detectPriceMax,
  detectSeatRange,
  filterLocalVehicles,
  findVehicleMatchesInPrompt,
  detectSortOption,
  getRouteForCategory,
  isSubjectivePrompt,
} from './catalog.js'
import { buildOfferSuggestions, buildOfferUiAction, detectOfferQuery, summarizeOffers, uniqueVehicleIds } from './offers.js'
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
import { getCatalogVehicle } from '../catalogStore.js'
import { buildFollowUpSuggestions, resolveSuggestionContext } from './followUpSuggestions.js'
import { finalizeAgentTurnResponse } from './finalizeTurnResponse.js'
import { SMALL_TALK_STARTER_PROMPTS } from './smallTalk.js'
import { getAvailableTools, getVisibleComponentCapabilities } from './registry.js'
import { repairUiAction, validateUiAction } from './validation.js'
import { searchOffersSql, searchVehicles, searchVehiclesSql } from '../storage.js'
import { initialUiState } from '../../src/lib/uiState.js'

const FALLBACK_CONVERSATION_ID = 'ephemeral-conversation'
const resolveConversationId = (request: AgentTurnRequest) => request.conversation_id ?? FALLBACK_CONVERSATION_ID
const resolveUiState = (request: AgentTurnRequest): UIState => request.ui_state ?? initialUiState

const buildResponse = (uiState: UIState, response: Omit<AgentTurnResponse, 'ok'>): AgentTurnResponse =>
  finalizeAgentTurnResponse(uiState, {
    ok: true,
    ...response,
  })

const heuristicUsage: AgentTurnResponse['usage'] = {
  planner: 'heuristic',
  input_tokens: null,
  output_tokens: null,
  estimated_cost_usd: null,
}

const logTurn = (payload: Record<string, unknown>) => {
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), planner: 'heuristic', ...payload }))
}

const canUse = (tools: string[], toolName: string) => tools.includes(toolName)
const mapVehiclesToIds = (matches: Array<{ id: string }>) => matches.map((vehicle) => vehicle.id)

type PlanningContext = {
  request: NormalizedAgentTurnRequest
  availableTools: string[]
  toolsCalled: string[]
  retrieval: AgentTurnResponse['retrieval']
  prompt: string
  normalized: string
  category: ReturnType<typeof detectCategory>
  fuel: ReturnType<typeof detectFuel>
  priceMax: number | undefined
  seatRange: ReturnType<typeof detectSeatRange>
  drivetrain: ReturnType<typeof detectDrivetrain>
  sortOption: string | undefined
}

type NormalizedAgentTurnRequest = AgentTurnRequest & { ui_state: UIState; conversation_id: string }

const describeSeats = (min: number | undefined, max: number | undefined) => {
  if (min !== undefined && max !== undefined) return min === max ? `exactly ${min} seats` : `${min}-${max} seats`
  if (min !== undefined) return `${min}+ seats`
  if (max !== undefined) return `up to ${max} seats`
  return ''
}

const buildFilterResponse = (filters: FilterState) => {
  const noun = filters.body_style ?? 'vehicles'
  const fuel = filters.fuel ? ` (${filters.fuel.toLowerCase()})` : ''
  const price = filters.price_max !== undefined ? ` under $${filters.price_max.toLocaleString()}` : ''
  const extras = [
    describeSeats(filters.seats_min, filters.seats_max),
    filters.drivetrain ? `${filters.drivetrain} available` : '',
  ].filter(Boolean)
  const withClause = extras.length > 0 ? ` with ${extras.join(' and ')}` : ''
  return `Showing Hyundai ${noun}${fuel}${price}${withClause}.`
}

const buildFilterSet = (context: PlanningContext): FilterState => {
  const filters: FilterState = context.category
    ? { body_style: context.category }
    : { ...context.request.ui_state.active_filters }

  if (context.fuel) {
    filters.fuel = context.fuel
  }
  if (context.priceMax !== undefined) {
    filters.price_max = context.priceMax
  }
  if (context.seatRange !== undefined || context.drivetrain) {
    // "Which cars have AWD / 7 seats?" asks about the lineup, not the vehicles currently pinned by id.
    delete filters.ids
  }
  if (context.seatRange !== undefined) {
    // A new seat question replaces any earlier seat bounds.
    delete filters.seats_min
    delete filters.seats_max
    if (context.seatRange.min !== undefined) filters.seats_min = context.seatRange.min
    if (context.seatRange.max !== undefined) filters.seats_max = context.seatRange.max
  }
  if (context.drivetrain) {
    filters.drivetrain = context.drivetrain
  }

  if (isSubjectivePrompt(context.prompt) && context.request.ui_state.active_filters.ids && !filters.ids) {
    filters.ids = context.request.ui_state.active_filters.ids
  }

  return filters
}

const populateLocalFilterFallback = (context: PlanningContext, filters: FilterState) => {
  const localHits = filterLocalVehicles(filters)
  context.retrieval.sql_vehicle_ids = mapVehiclesToIds(localHits)
}

const planOffers = async (context: PlanningContext) => {
  const offerQuery = detectOfferQuery(context.prompt)
  if (!offerQuery) {
    return null
  }

  const matchedIds = [...new Set(findVehicleMatchesInPrompt(context.prompt).map((vehicle) => vehicle.id))]
  const singleVehicleId = matchedIds.length === 1 ? matchedIds[0] : undefined
  context.toolsCalled.push('search_offers')
  const hits = await searchOffersSql({
    vehicle_ids: matchedIds.length > 0 ? matchedIds : undefined,
    body_style: matchedIds.length === 0 ? context.category : undefined,
    offer_type: offerQuery.offerType,
    apr_max: offerQuery.aprMax,
    term_months: offerQuery.termMonths,
    monthly_max: offerQuery.monthlyMax,
    limit: 40,
  })
  const vehicleIds = uniqueVehicleIds(hits)
  context.retrieval.sql_vehicle_ids = vehicleIds

  return {
    intent: {
      type: 'find_offers',
      query: context.prompt,
      ...(vehicleIds.length > 0 ? { vehicle_ids: vehicleIds } : {}),
    },
    uiAction: hits.length > 0 ? buildOfferUiAction(vehicleIds, singleVehicleId, context.availableTools, Boolean(offerQuery.rank)) : null,
    responseText: summarizeOffers(hits, offerQuery, singleVehicleId),
    suggestions: buildOfferSuggestions(hits, offerQuery, singleVehicleId),
  }
}

const planClearFilters = (context: PlanningContext) => {
  if (!/clear filters|reset filters|start over/i.test(context.prompt)) {
    return null
  }
  if (!canUse(context.availableTools, 'clear_filters')) {
    return null
  }

  return {
    intent: { type: 'clear_filters' },
    uiAction: { type: 'clear_filters' } as const,
    responseText: 'Clearing the current vehicle filters.',
  }
}

const planComparison = (context: PlanningContext) => {
  const comparison = resolveComparisonRequest(context.prompt, context.request.ui_state, getCatalogVehicle)
  if (!comparison) {
    return null
  }
  if (!canUse(context.availableTools, 'compare_vehicles')) {
    return null
  }

  const vehicleIds = mapVehiclesToIds(comparison.vehicles)
  return {
    intent: { type: 'compare_vehicles', vehicle_ids: vehicleIds },
    uiAction: { type: 'compare_vehicles', vehicle_ids: vehicleIds } as const,
    responseText: buildComparisonResponse(comparison),
    highlightedSpecs: comparison.highlightedSpecs.length > 0 ? comparison.highlightedSpecs : undefined,
  }
}

const SORT_LABELS: Record<string, string> = {
  'price-asc': 'price, lowest first',
  'price-desc': 'price, highest first',
  name: 'name',
  featured: 'featured order',
}

const planSort = (context: PlanningContext) => {
  if (!context.sortOption || !canUse(context.availableTools, 'sort_vehicles')) {
    return null
  }

  return {
    intent: { type: 'sort_vehicles', query: context.sortOption },
    uiAction: { type: 'sort_vehicles', option: context.sortOption } as const,
    responseText: `Sorting the current vehicle grid by ${SORT_LABELS[context.sortOption] ?? context.sortOption}.`,
  }
}

const planFilterAction = async (context: PlanningContext) => {
  if (isSubjectivePrompt(context.prompt)) {
    return null
  }

  if (!(context.priceMax !== undefined || context.fuel || context.category || context.seatRange !== undefined || context.drivetrain)) {
    return null
  }
  if (!canUse(context.availableTools, 'update_vehicle_filters')) {
    return null
  }

  const filters = buildFilterSet(context)
  context.toolsCalled.push('search_vehicles_sql')
  try {
    const sqlHits = await searchVehiclesSql(filters)
    context.retrieval.sql_vehicle_ids = mapVehiclesToIds(sqlHits)
  } catch {
    // Preserve site actions when Postgres is unavailable by falling back to the local catalog seed.
    populateLocalFilterFallback(context, filters)
  }

  const isPureCategoryNavigation =
    context.category &&
    context.priceMax === undefined &&
    context.fuel === undefined &&
    context.seatRange === undefined &&
    context.drivetrain === undefined

  const exactVehicleAnalysis = analyzeExactVehiclePrompt(context.prompt, context.request.input_source)
  const singleVehicleMatch = exactVehicleAnalysis.singleVehicleMatch
  const hasExtraConstraint = exactVehicleAnalysis.hasAdditionalConstraint

  if (exactVehicleAnalysis.constrainedFilters) {
    Object.assign(filters, exactVehicleAnalysis.constrainedFilters)
  }

  if (/show|find|browse/i.test(context.normalized) && isPureCategoryNavigation && canUse(context.availableTools, 'navigate')) {
    const route = getRouteForCategory(context.category as NonNullable<typeof context.category>)
    return {
      intent: { type: 'find_vehicles', filters, route },
      uiAction: { type: 'navigate', url: route } as const,
      responseText: `Showing Hyundai ${context.category}.`,
    }
  }

  return {
    intent: {
      type: 'find_vehicles',
      filters,
      ...(singleVehicleMatch && hasExtraConstraint ? { vehicle_ids: [singleVehicleMatch.id] } : {}),
    },
    uiAction: { type: 'update_vehicle_filters', filters } as const,
    responseText: singleVehicleMatch && hasExtraConstraint
      ? buildConstrainedVehicleResponse(singleVehicleMatch, filters)
      : buildFilterResponse(filters),
  }
}

const planHighlight = (context: PlanningContext) => {
  const exactVehicleAnalysis = analyzeExactVehiclePrompt(context.prompt, context.request.input_source)
  if (!exactVehicleAnalysis.singleVehicleMatch) {
    return null
  }

  const vehicle = exactVehicleAnalysis.singleVehicleMatch
  if (!exactVehicleAnalysis.shouldNavigateToDetail) {
    return null
  }

  if (canUse(context.availableTools, 'navigate')) {
    return {
      intent: { type: 'view_vehicle_detail', vehicle_ids: [vehicle.id], route: `/vehicles/${vehicle.id}` },
      uiAction: { type: 'navigate', url: `/vehicles/${vehicle.id}` } as const,
      responseText: buildVehicleDetailResponse(vehicle),
    }
  }

  if (!canUse(context.availableTools, 'highlight_vehicle')) {
    return null
  }

  return {
    intent: { type: 'highlight_vehicle', vehicle_ids: [vehicle.id] },
    uiAction: { type: 'highlight_vehicle', id: vehicle.id } as const,
    responseText: `Highlighting ${vehicle.year} ${vehicle.model}.`,
  }
}

const planVehicleOverview = (context: PlanningContext) => {
  const exactVehicleAnalysis = analyzeExactVehiclePrompt(context.prompt, context.request.input_source)
  const vehicle = exactVehicleAnalysis.singleVehicleMatch

  if (!vehicle || !isVehicleOverviewPrompt(context.prompt, vehicle)) {
    return null
  }

  if (!canUse(context.availableTools, 'update_vehicle_filters')) {
    return null
  }

  context.retrieval.sql_vehicle_ids = [vehicle.id]

  return {
    intent: { type: 'answer_question', query: context.prompt, vehicle_ids: [vehicle.id] },
    uiAction: { type: 'update_vehicle_filters', filters: { ids: [vehicle.id] } } as const,
    responseText: buildVehicleOverviewResponse(vehicle),
  }
}

const planVehicleSpecQuestion = (context: PlanningContext) => {
  const exactVehicleAnalysis = analyzeExactVehiclePrompt(context.prompt, context.request.input_source)
  const specQuestion = resolveVehicleSpecQuestion(context.prompt, exactVehicleAnalysis.vehicleMatches)
  if (!specQuestion) {
    return null
  }
  if (!canUse(context.availableTools, 'update_vehicle_filters')) {
    return null
  }

  const matchedVehicleIds = specQuestion.matchedVehicles.map((vehicle) => vehicle.id)
  context.retrieval.sql_vehicle_ids = matchedVehicleIds

  return {
    intent: {
      type: 'answer_question',
      query: context.prompt,
      vehicle_ids: matchedVehicleIds,
    },
    uiAction: { type: 'update_vehicle_filters' as const, filters: { ids: matchedVehicleIds } },
    responseText: buildVehicleSpecResponse(specQuestion.matchedVehicles, specQuestion.highlightedSpecs),
    highlightedSpecs: specQuestion.highlightedSpecs,
  }
}

const planSubjective = async (context: PlanningContext) => {
  if (!isSubjectivePrompt(context.prompt)) {
    return null
  }

  const activeFilters = buildFilterSet(context)
  if (Object.keys(activeFilters).length > 0) {
    context.toolsCalled.push('search_vehicles_sql')
    try {
      const sqlHits = await searchVehiclesSql(activeFilters)
      context.retrieval.sql_vehicle_ids = mapVehiclesToIds(sqlHits)
    } catch {
      populateLocalFilterFallback(context, activeFilters)
    }
  }

  context.toolsCalled.push('search_semantic')
  const semanticHits = await searchVehicles(context.prompt, 3)
  const constrainedSemanticHits = activeFilters.ids && activeFilters.ids.length > 0
    ? semanticHits.filter((hit) => activeFilters.ids?.includes(hit.id))
    : semanticHits
  context.retrieval.semantic_vehicle_ids = constrainedSemanticHits.map((hit) => hit.id)
  const lead = constrainedSemanticHits[0]
  if (!lead) {
    return null
  }

  if (canUse(context.availableTools, 'update_vehicle_filters') && Object.keys(activeFilters).length > 0) {
    return {
      intent: { type: 'filter_and_recommend', filters: activeFilters, vehicle_ids: [lead.id], query: context.prompt },
      uiAction: { type: 'update_vehicle_filters', filters: activeFilters, highlight_vehicle_id: lead.id } as const,
      responseText: `I filtered the ${activeFilters.body_style?.toLowerCase() ?? 'vehicle'} list${activeFilters.price_max !== undefined ? ` to under $${activeFilters.price_max.toLocaleString()}` : ''} and highlighted the ${lead.model}. ${lead.blurb}`,
    }
  }

  if (canUse(context.availableTools, 'highlight_vehicle')) {
    return {
      intent: { type: 'recommend_vehicle', vehicle_ids: [lead.id], query: context.prompt },
      uiAction: { type: 'highlight_vehicle', id: lead.id } as const,
      responseText: `Highlighting ${lead.year} ${lead.model} based on your request.`,
    }
  }

  return {
    intent: { type: 'recommend_vehicle', vehicle_ids: [lead.id], query: context.prompt },
    uiAction: null,
    responseText: `A strong match is ${lead.year} ${lead.model}. ${lead.blurb}`,
  }
}

const withValidation = (
  uiAction: UIAction | null,
  request: NormalizedAgentTurnRequest,
  responseText: string,
  suggestions: string[],
  usage: AgentTurnResponse['usage'],
  intent: AgentTurnResponse['intent'],
  toolsCalled: string[],
  retrieval: AgentTurnResponse['retrieval'],
  highlightedSpecs?: VehicleSpecKey[],
): AgentTurnResponse => {
  const firstValidation = validateUiAction(uiAction, request.ui_state)
  if (firstValidation.status === 'passed') {
    return buildResponse(request.ui_state, {
      conversation_id: request.conversation_id ?? FALLBACK_CONVERSATION_ID,
      intent,
      ui_action: uiAction,
      response: responseText,
      highlighted_specs: highlightedSpecs,
      suggestions,
      usage,
      tools_called: toolsCalled,
      retrieval,
      validation: firstValidation,
    })
  }

  const repairedAction = repairUiAction(uiAction, request.ui_state)
  if (repairedAction) {
    const secondValidation = validateUiAction(repairedAction, request.ui_state)
    if (secondValidation.status === 'passed') {
      return buildResponse(request.ui_state, {
        conversation_id: request.conversation_id ?? FALLBACK_CONVERSATION_ID,
        intent,
        ui_action: repairedAction,
        response: responseText,
        highlighted_specs: highlightedSpecs,
        suggestions,
        usage,
        tools_called: toolsCalled,
        retrieval,
        validation: {
          status: 'retried',
          retries: 1,
          errors: firstValidation.errors,
        },
      })
    }
  }

  return buildResponse(request.ui_state, {
    conversation_id: request.conversation_id ?? FALLBACK_CONVERSATION_ID,
    intent,
    ui_action: null,
    response: responseText,
    highlighted_specs: highlightedSpecs,
    suggestions,
    usage,
    tools_called: toolsCalled,
    retrieval,
    validation: {
      status: 'failed',
      retries: repairedAction ? 1 : 0,
      errors: firstValidation.errors,
    },
  })
}

export const executeHeuristicAgentTurn = async (request: AgentTurnRequest): Promise<AgentTurnResponse> => {
  const uiState = resolveUiState(request)
  const normalizedRequest: NormalizedAgentTurnRequest = {
    ...request,
    conversation_id: resolveConversationId(request),
    ui_state: uiState,
  }
  const prompt = request.prompt.trim()
  const categorySelection =
    normalizedRequest.input_source?.type === 'category_button'
      ? (normalizedRequest.input_source.category as ReturnType<typeof detectCategory>)
      : undefined
  const availableTools = getAvailableTools(uiState)
  const componentCapabilities = getVisibleComponentCapabilities(uiState)
  const toolsCalled: string[] = []
  const retrieval = { sql_vehicle_ids: [] as string[], semantic_vehicle_ids: [] as string[] }

  const context: PlanningContext = {
    request: normalizedRequest,
    availableTools,
    toolsCalled,
    retrieval,
    prompt,
    normalized: prompt.toLowerCase(),
    category: categorySelection ?? detectCategory(prompt),
    fuel: normalizedRequest.input_source?.type === 'category_button' ? undefined : detectFuel(prompt),
    priceMax: detectPriceMax(prompt),
    seatRange: detectSeatRange(prompt),
    drivetrain: detectDrivetrain(prompt),
    sortOption: detectSortOption(prompt),
  }

  // Nothing matched: say so plainly, without changing the page or listing unrelated cars.
  let intent: AgentTurnResponse['intent'] = { type: UNANSWERABLE_INTENT, query: prompt }
  let uiAction: UIAction | null = null
  let responseText = UNANSWERABLE_RESPONSE
  let highlightedSpecs: VehicleSpecKey[] | undefined

  const plannedAction =
    planClearFilters(context) ??
    (await planOffers(context)) ??
    planComparison(context) ??
    planVehicleSpecQuestion(context) ??
    planSort(context) ??
    planVehicleOverview(context) ??
    planHighlight(context) ??
    (await planFilterAction(context)) ??
    (await planSubjective(context))

  if (plannedAction) {
    intent = plannedAction.intent
    uiAction = plannedAction.uiAction
    responseText = plannedAction.responseText
    highlightedSpecs = plannedAction.highlightedSpecs
  }

  const suggestionContext = resolveSuggestionContext({
    uiAction,
    retrieval,
    currentFilters: uiState.active_filters,
    detectedCategory: context.category,
  })
  // Offer answers come with offer-specific chips; everything else uses the general builder.
  const plannedSuggestions = plannedAction && 'suggestions' in plannedAction ? plannedAction.suggestions : undefined
  const suggestions = !plannedAction
    ? SMALL_TALK_STARTER_PROMPTS
    : plannedSuggestions && plannedSuggestions.length >= 2
      ? plannedSuggestions
      : buildFollowUpSuggestions(suggestionContext)

  const result = withValidation(uiAction, normalizedRequest, responseText, suggestions, heuristicUsage, intent, toolsCalled, retrieval, highlightedSpecs)

  logTurn({
    prompt,
    intent: result.intent,
    tools_called: result.tools_called,
    retrieval: result.retrieval,
    ui_action: result.ui_action,
    validation: result.validation,
    response: result.response,
    usage: result.usage,
    available_tools: availableTools,
    component_capabilities: componentCapabilities,
  })

  return result
}
