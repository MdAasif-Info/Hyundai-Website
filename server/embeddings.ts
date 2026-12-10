import { createHash } from 'node:crypto'
import { getConfig } from './config.js'

const config = getConfig()

const MAX_ATTEMPTS = 6
const BASE_DELAY_MS = 2_000
const MAX_DELAY_MS = 60_000

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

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

/** text-embedding-3-* models can return shorter, still-normalized vectors natively. */
const supportsDimensionsParam = (model: string) => model.startsWith('text-embedding-3')

const parseRetryAfterMs = (response: Response) => {
  const seconds = Number(response.headers.get('retry-after'))
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined
}

const buildOpenAiEmbeddings = async (inputs: string[]) => {
  if (!config.openAiApiKey) {
    throw new Error('OPENAI_API_KEY is required when EMBEDDING_PROVIDER=openai')
  }

  const body = JSON.stringify({
    model: config.embeddingModel,
    input: inputs,
    ...(supportsDimensionsParam(config.embeddingModel) ? { dimensions: config.embeddingDimensions } : {}),
  })

  let lastError: unknown
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    let retryAfterMs: number | undefined
    try {
      const response = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openAiApiKey}`,
        },
        body,
      })

      if (response.ok) {
        const payload = (await response.json()) as { data: Array<{ embedding: number[]; index: number }> }
        const vectors = [...payload.data].sort((a, b) => a.index - b.index).map((item) => item.embedding)
        if (vectors.length !== inputs.length) {
          throw new Error(`OpenAI returned ${vectors.length} embeddings for ${inputs.length} inputs`)
        }
        for (const vector of vectors) {
          if (vector.length !== config.embeddingDimensions) {
            // Never store or query with a vector of the wrong size for the pgvector column.
            throw new Error(`Embedding has ${vector.length} dimensions, expected ${config.embeddingDimensions}`)
          }
        }
        return vectors
      }

      const text = await response.text()
      const error = new Error(`OpenAI embeddings request failed: ${response.status} ${text.slice(0, 300)}`)
      // 4xx other than 408/429 (bad key, bad input) will not succeed on retry.
      if (response.status < 500 && response.status !== 408 && response.status !== 429) {
        throw Object.assign(error, { permanent: true })
      }
      retryAfterMs = parseRetryAfterMs(response)
      lastError = error
    } catch (error) {
      if ((error as { permanent?: boolean }).permanent) throw error
      lastError = error
    }

    if (attempt < MAX_ATTEMPTS - 1) {
      const backoff = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt)
      await sleep(retryAfterMs ?? Math.round(backoff / 2 + Math.random() * (backoff / 2)))
    }
  }

  throw lastError
}

/** Embeds many inputs in one request (OpenAI) or locally (mock). Order is preserved. */
export const createEmbeddings = async (inputs: string[]) => {
  if (inputs.length === 0) return []
  if (config.embeddingProvider === 'openai') {
    return buildOpenAiEmbeddings(inputs)
  }
  return inputs.map((input) => buildMockEmbedding(input, config.embeddingDimensions))
}

export const createEmbedding = async (input: string) => (await createEmbeddings([input]))[0]

/** Identifies the vector space; stored rows must be re-embedded when this changes. */
export const embeddingKey = () => `${config.embeddingProvider}:${config.embeddingModel}:${config.embeddingDimensions}`

export const vectorLiteral = (values: number[]) => `[${values.join(',')}]`
