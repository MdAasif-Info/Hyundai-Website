export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const randomBetween = (min: number, max: number) => Math.round(min + Math.random() * Math.max(0, max - min))

/** Exponential backoff with full jitter, capped at maxDelayMs. */
export const backoffDelay = (attempt: number, baseDelayMs: number, maxDelayMs: number) =>
  randomBetween(0, Math.min(maxDelayMs, baseDelayMs * 2 ** attempt))

export class RetryableError extends Error {
  readonly retryAfterMs?: number

  constructor(message: string, retryAfterMs?: number) {
    super(message)
    this.name = 'RetryableError'
    this.retryAfterMs = retryAfterMs
  }
}

export type RetryOptions = {
  attempts: number
  baseDelayMs: number
  maxDelayMs: number
  /** Return false to fail fast (e.g. HTTP 404 or 400). Defaults to always retry. */
  shouldRetry?: (error: unknown) => boolean
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void
}

/**
 * Runs `work` up to `attempts` times. A RetryableError carrying `retryAfterMs`
 * (e.g. from a 429 Retry-After header) overrides the computed backoff.
 */
export const withRetry = async <T>(work: (attempt: number) => Promise<T>, options: RetryOptions): Promise<T> => {
  let lastError: unknown

  for (let attempt = 0; attempt < options.attempts; attempt += 1) {
    try {
      return await work(attempt)
    } catch (error) {
      lastError = error
      const isLast = attempt === options.attempts - 1
      if (isLast || (options.shouldRetry && !options.shouldRetry(error))) {
        break
      }

      const hinted = error instanceof RetryableError ? error.retryAfterMs : undefined
      const delayMs = hinted ?? backoffDelay(attempt, options.baseDelayMs, options.maxDelayMs)
      options.onRetry?.({ attempt: attempt + 1, delayMs, error })
      await sleep(delayMs)
    }
  }

  throw lastError
}
