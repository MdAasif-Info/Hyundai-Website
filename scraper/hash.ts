import { createHash } from 'node:crypto'

/**
 * Deterministic JSON: object keys sorted, undefined dropped. Two records with the
 * same content always produce the same string regardless of property order.
 */
export const canonicalJson = (value: unknown): string => {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value ?? null)
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`
}

export const sha256 = (input: string) => createHash('sha256').update(input).digest('hex')

/** SHA-256 of the canonical JSON of `value`. */
export const contentHash = (value: unknown) => sha256(canonicalJson(value))
