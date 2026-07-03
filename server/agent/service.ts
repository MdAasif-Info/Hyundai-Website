import { getConfig } from '../config.js'
import type { AgentTurnRequest, AgentTurnResponse } from '../../shared/agent.js'
import { executeHeuristicAgentTurn } from './heuristicPlanner.js'
import { executeToolCallingAgentTurn } from './toolCallingPlanner.js'

const config = getConfig()

export const executeAgentTurn = async (request: AgentTurnRequest): Promise<AgentTurnResponse> => {
  if (config.plannerProvider === 'openai') {
    return executeToolCallingAgentTurn(request)
  }

  return executeHeuristicAgentTurn(request)
}
