export type ModelPricing = {
  inputUsdPer1kTokens: number
  outputUsdPer1kTokens: number
}

export const modelPricingByName: Record<string, ModelPricing> = {
  'gpt-5.5': {
    inputUsdPer1kTokens: 0.005,
    outputUsdPer1kTokens: 0.03,
  },
  'gpt-5.4': {
    inputUsdPer1kTokens: 0.0025,
    outputUsdPer1kTokens: 0.015,
  },
  'gpt-5.4-mini': {
    inputUsdPer1kTokens: 0.00075,
    outputUsdPer1kTokens: 0.0045,
  },
  'gpt-5.4-nano': {
    inputUsdPer1kTokens: 0.0002,
    outputUsdPer1kTokens: 0.00125,
  },
}

export const estimateModelCostUsd = (modelName: string, inputTokens: number | null, outputTokens: number | null) => {
  const pricing = modelPricingByName[modelName]
  if (!pricing || inputTokens === null || outputTokens === null) {
    return null
  }

  const inputCost = (inputTokens / 1000) * pricing.inputUsdPer1kTokens
  const outputCost = (outputTokens / 1000) * pricing.outputUsdPer1kTokens

  return inputCost + outputCost
}