import { useSyncExternalStore } from 'react'
import { vehicles as bundledVehicles, type Vehicle } from '../data/hyundaiData'

/**
 * Client-side vehicle catalog.
 *
 * Renders immediately with the bundled static data (src/data/hyundaiData.ts),
 * then swaps in the scraped catalog from GET /api/catalog/vehicles. If the API
 * fails, times out or returns nothing usable, the bundled data stays in place.
 * The browser only talks to our API; it never sees database credentials.
 */

const CATALOG_ENDPOINT = '/api/catalog/vehicles'
const DEFAULT_TIMEOUT_MS = 5_000

let current: Vehicle[] = bundledVehicles
const listeners = new Set<() => void>()
let loadPromise: Promise<Vehicle[]> | null = null

export const getVehicles = () => current

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const setVehicles = (next: Vehicle[]) => {
  current = next
  for (const listener of listeners) listener()
}

/** React hook: re-renders when the catalog is replaced. */
export const useVehicles = () => useSyncExternalStore(subscribe, getVehicles, getVehicles)

const isVehicle = (value: unknown): value is Vehicle => {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<Vehicle>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.model === 'string' &&
    typeof candidate.year === 'number' &&
    typeof candidate.msrp === 'number' &&
    typeof candidate.category === 'string' &&
    Array.isArray(candidate.collections)
  )
}

/** Fetches and validates the catalog. Returns null when it should not be used. */
export const fetchVehicleCatalog = async (timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Vehicle[] | null> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(CATALOG_ENDPOINT, { signal: controller.signal, headers: { Accept: 'application/json' } })
    if (!response.ok) return null
    const payload = (await response.json()) as { vehicles?: unknown }
    const list = Array.isArray(payload.vehicles) ? payload.vehicles.filter(isVehicle) : []
    return list.length > 0 ? list : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Loads the remote catalog once per page load; safe to call from multiple components. */
export const loadVehicleCatalog = () => {
  loadPromise ??= fetchVehicleCatalog().then((list) => {
    if (list) setVehicles(list)
    return current
  })
  return loadPromise
}

/** Test helper. */
export const resetVehicleCatalog = () => {
  loadPromise = null
  setVehicles(bundledVehicles)
}
