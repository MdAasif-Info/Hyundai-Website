import { vehicles } from '../../src/data/hyundaiData.ts'
import type { AgentIntent, AgentTurnRequest, AgentTurnResponse, AgentUsage, ToolMemory, ToolName, UIAction } from '../../shared/agent.js'
import { getConfig } from '../config.js'
import { estimateModelCostUsd } from '../config/modelPricing.js'
import { finalizeAgentTurnResponse } from './finalizeTurnResponse.js'
import { getAvailableTools, getVisibleComponentCapabilities } from './registry.js'
import { repairUiAction, validateUiAction } from './validation.js'
import { searchVehicles as searchSemanticVehicles, searchVehiclesSql } from '../storage.js'
import { getPlannerToolSchemas } from '../planner/toolSchemas.js'
import { buildPlannerSystemPrompt } from '../prompts/plannerPrompt.js'
import { rerankCandidateIds } from '../retrieval/candidateReranker.js'
import { buildFollowUpSuggestions, resolveSuggestionContext } from './followUpSuggestions.js'
import {
  analyzeExactVehiclePrompt,
  buildConstrainedVehicleResponse,
  buildVehicleDetailResponse,
  resolveComparisonVehicleMatches,
} from './deterministicPromptIntents.js'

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
  request: AgentTurnRequest
  toolsCalled: string[]
  retrieval: AgentTurnResponse['retrieval']
  proposedAction: UIAction | null
  validation: AgentTurnResponse['validation']
  usage: AgentUsage
  toolMemory: ToolMemory | null
}

const mergeUiActions = (current: UIAction | null, next: UIAction): UIAction => {
  if (current?.type === 'update_vehicle_filters' && next.type === 'highlight_vehicle') {
    return {
      ...current,
      highlight_vehicle_id: next.id,
    }
  }

  if (current?.type === 'highlight_vehicle' && next.type === 'update_vehicle_filters') {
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
  availableActions,
  componentCapabilities,
  uiState,
  intent,
  uiAction,
  response,
  vehiclesForSuggestions,
  suggestionCategory,
  suggestionFilters,
  retrievalIds,
}: {
  prompt: string
  availableActions: ToolName[]
  componentCapabilities: ReturnType<typeof getVisibleComponentCapabilities>
  uiState: AgentTurnRequest['ui_state']
  intent: AgentIntent
  uiAction: UIAction
  response: string
  vehiclesForSuggestions: typeof vehicles
  suggestionCategory?: string
  suggestionFilters?: PlannerFilterState
  retrievalIds: string[]
}): AgentTurnResponse => {
  const result = finalizeAgentTurnResponse(uiState, {
    ok: true,
    intent,
    ui_action: uiAction,
    response,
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

const hasOwnValues = (filters: PlannerFilterState) =>
  filters.body_style !== undefined ||
  filters.fuel !== undefined ||
  filters.price_max !== undefined ||
  (filters.ids !== undefined && filters.ids.length > 0)

const readSearchVehicleFilters = (args: Record<string, unknown>): PlannerFilterState => {
  const bodyStyle = readString(args.body_style)
  const fuel = readString(args.fuel)
  const ids = readStringArray(args.ids)
  const priceMax = typeof args.price_max === 'number' ? args.price_max : undefined

  return {
    ...(bodyStyle ? { body_style: bodyStyle } : {}),
    ...(fuel === 'Gas' || fuel === 'Hybrid' || fuel === 'Electric' ? { fuel } : {}),
    ...(priceMax !== undefined ? { price_max: priceMax } : {}),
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
  const validation = validateUiAction(proposedAction, context.request.ui_state)
  if (validation.status === 'passed') {
    context.proposedAction = mergeUiActions(context.proposedAction, proposedAction)
    context.validation = validation
    return { ok: true, proposed_action: context.proposedAction, validation }
  }

  const repaired = repairUiAction(proposedAction, context.request.ui_state)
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
  const filters = readSearchVehicleFilters(args)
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
  const candidateIds = explicitCandidateIds.length > 0 ? explicitCandidateIds : cachedCandidateIds
  const requestedLimit = readNumber(args.limit, 4)
  const semanticLimit = candidateIds.length > 0 ? vehicles.length : requestedLimit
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
    const suggestions = buildFollowUpSuggestions(suggestionContext)
    return {
      type: 'final',
      value: {
        intent: args.intent as AgentIntent,
        response: readString(args.response),
        suggestions,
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

export const executeToolCallingAgentTurn = async (request: AgentTurnRequest): Promise<AgentTurnResponse> => {
  const prompt = request.prompt.trim()
  const availableActions = getAvailableTools(request.ui_state).filter(
    (tool): tool is ToolName => tool !== 'searchVehicles' && tool !== 'searchKnowledge',
  )
  const componentCapabilities = getVisibleComponentCapabilities(request.ui_state)

  const deterministicComparison = resolveComparisonVehicleMatches(prompt)
  if (deterministicComparison && availableActions.includes('compare_vehicles')) {
    const vehicleIds = deterministicComparison.map((vehicle) => vehicle.id)
    return buildDeterministicResponse({
      prompt,
      availableActions,
      componentCapabilities,
      uiState: request.ui_state,
      intent: { type: 'compare_vehicles', vehicle_ids: vehicleIds },
      uiAction: { type: 'compare_vehicles', vehicle_ids: vehicleIds },
      response: `Opening a comparison for ${deterministicComparison[0]?.model} and ${deterministicComparison[1]?.model}.`,
      vehiclesForSuggestions: deterministicComparison,
      retrievalIds: vehicleIds,
    })
  }

  const exactVehicleAnalysis = analyzeExactVehiclePrompt(prompt, request.input_source)
  if (exactVehicleAnalysis.singleVehicleMatch) {
    const vehicle = exactVehicleAnalysis.singleVehicleMatch

    if (exactVehicleAnalysis.futureVehiclesRoute) {
      const filters = { body_style: 'Future Vehicles' as const }
      const uiAction = availableActions.includes('navigate')
        ? ({ type: 'navigate', url: exactVehicleAnalysis.futureVehiclesRoute } as const)
        : ({ type: 'update_vehicle_filters', filters } as const)

      return buildDeterministicResponse({
        prompt,
        availableActions,
        componentCapabilities,
        uiState: request.ui_state,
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
        availableActions,
        componentCapabilities,
        uiState: request.ui_state,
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

    if (exactVehicleAnalysis.shouldNavigateToDetail && availableActions.includes('navigate')) {
      return buildDeterministicResponse({
        prompt,
        availableActions,
        componentCapabilities,
        uiState: request.ui_state,
        intent: { type: 'view_vehicle_detail', vehicle_ids: [vehicle.id], route: `/vehicles/${vehicle.id}` },
        uiAction: { type: 'navigate', url: `/vehicles/${vehicle.id}` },
        response: buildVehicleDetailResponse(vehicle),
        vehiclesForSuggestions: [vehicle],
        suggestionCategory: vehicle.category,
        retrievalIds: [vehicle.id],
      })
    }
  }

  const toolsCalled: string[] = []
  const retrieval = { sql_vehicle_ids: [] as string[], semantic_vehicle_ids: [] as string[] }
  const executionContext: ToolExecutionContext = {
    request,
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
        uiState: request.ui_state,
        toolMemory: sessionToolMemory,
        availableActions,
        inputSource: request.input_source,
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

  const result = finalizeAgentTurnResponse(request.ui_state, {
    ok: true,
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
