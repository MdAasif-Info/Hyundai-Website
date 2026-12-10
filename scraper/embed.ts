import { createEmbeddings } from '../server/embeddings.ts'
import { scraperConfig } from './config.ts'
import { createLogger } from './logger.ts'

const log = createLogger('embed')

/**
 * Embeds `items` in batches (one API request per batch). Retries, 429 handling
 * and the dimension check live in server/embeddings.ts so the chatbot's query
 * vectors and these stored vectors always come from the same code path.
 */
export const embedAll = async <T extends { id: string; searchDocument: string }>(items: T[]) => {
  const results: Array<T & { embedding: number[] }> = []
  const { batchSize } = scraperConfig.embeddings

  for (let start = 0; start < items.length; start += batchSize) {
    const batch = items.slice(start, start + batchSize)
    const vectors = await createEmbeddings(batch.map((item) => item.searchDocument))
    batch.forEach((item, index) => results.push({ ...item, embedding: vectors[index] }))
    log.info('embedded batch', { from: start, count: batch.length, total: items.length })
  }

  return results
}
