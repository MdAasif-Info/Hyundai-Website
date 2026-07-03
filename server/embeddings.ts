import { createHash } from 'node:crypto'
import { getConfig } from './config.js'

const config = getConfig()

const normalizeVector = (values: number[]) => {
  const magnitude = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) || 1
  return values.map((value) => value / magnitude)
}

const buildMockEmbedding = (input: string, dimensions: number) => {
  const tokens = input.toLowerCase().split(/\s+/).filter(Boolean)
  const vector = Array.from({ length: dimensions }, () => 0)

  for (const token of tokens) {
    const digest = createHash('sha256').update(token).digest()
    for (let index = 0; index < dimensions; index += 1) {
      const byte = digest[index % digest.length] ?? 0
      vector[index] += (byte / 255) * 2 - 1
    }
  }

  return normalizeVector(vector)
}

const buildOpenAiEmbedding = async (input: string) => {
  if (!config.openAiApiKey) {
    throw new Error('OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai')
  }

  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.openAiApiKey}`,
    },
    body: JSON.stringify({
      model: config.embeddingModel,
      input,
    }),
  })

  if (!response.ok) {
    const body = await response.text()
    throw new Error(`OpenAI embeddings request failed: ${response.status} ${body}`)
  }

  const payload = (await response.json()) as {
    data: Array<{ embedding: number[] }>
  }

  const vector = payload.data[0]?.embedding
  if (!vector) {
    throw new Error('OpenAI embeddings response did not include a vector')
  }

  if (vector.length !== config.embeddingDimensions) {
    return vector.slice(0, config.embeddingDimensions)
  }

  return vector
}

export const createEmbedding = async (input: string) => {
  if (config.embeddingProvider === 'openai') {
    return buildOpenAiEmbedding(input)
  }

  return buildMockEmbedding(input, config.embeddingDimensions)
}

export const vectorLiteral = (values: number[]) => `[${values.join(',')}]`
