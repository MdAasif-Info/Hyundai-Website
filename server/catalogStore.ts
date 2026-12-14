import { vehicles as staticVehicles, type Vehicle } from '../src/data/hyundaiData.ts'

/**
 * In-memory vehicle catalog shared by the API and the agent.
 *
 * Starts with the bundled static data so the server works with no database, then
 * is replaced by the scraped catalog from Postgres (refreshed periodically). If
 * the database is unreachable or returns nothing, the last good catalog is kept.
 */

export type CatalogSource = 'static' | 'database'
type Listener = (vehicles: Vehicle[]) => void

let current: Vehicle[] = staticVehicles
let byId = new Map(current.map((vehicle) => [vehicle.id, vehicle]))
let source: CatalogSource = 'static'
let loadedAt: string | null = null
const listeners = new Set<Listener>()

// Fields the browser may see: every key used by the bundled catalog, plus scraped-only fields
// (offers, hero media) that the bundled data never sets. New scraped Vehicle fields must be listed here.
const publicVehicleKeys = new Set<string>([
  ...staticVehicles.flatMap((vehicle) => Object.keys(vehicle)),
  'tagline',
  'offers',
  'heroVideoUrl',
  'heroPosterUrl',
  'heroImageUrl',
])

/** Drops anything that is not a known Vehicle field before it leaves the server. */
export const toPublicVehicle = (vehicle: Vehicle): Vehicle =>
  Object.fromEntries(Object.entries(vehicle).filter(([key, value]) => publicVehicleKeys.has(key) && value !== null)) as Vehicle

export const getCatalogVehicles = () => current

export const getCatalogVehicle = (id: string) => byId.get(id) ?? null

export const getCatalogStatus = () => ({ source, loadedAt, count: current.length })

/** Called whenever the catalog is replaced (and once immediately on subscribe). */
export const onCatalogChange = (listener: Listener) => {
  listeners.add(listener)
  listener(current)
  return () => listeners.delete(listener)
}

export const replaceCatalog = (vehicles: Vehicle[], nextSource: CatalogSource) => {
  current = vehicles
  byId = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]))
  source = nextSource
  loadedAt = new Date().toISOString()
  for (const listener of listeners) listener(current)
}

/** Loads from the database; keeps the current catalog on error or an empty result. */
export const refreshCatalog = async (loader: () => Promise<Vehicle[]>) => {
  try {
    const vehicles = await loader()
    if (vehicles.length > 0) {
      replaceCatalog(vehicles, 'database')
    }
    return vehicles.length > 0
  } catch (error) {
    console.warn(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        scope: 'catalogStore.refresh',
        message: error instanceof Error ? error.message : String(error),
      }),
    )
    return false
  }
}

export const startCatalogRefresh = (loader: () => Promise<Vehicle[]>, intervalMs = 5 * 60_000) => {
  void refreshCatalog(loader)
  const timer = setInterval(() => void refreshCatalog(loader), intervalMs)
  timer.unref()
  return () => clearInterval(timer)
}

let inFlight: Promise<boolean> | null = null
let lastAttemptAt = 0
const RETRY_AFTER_FAILURE_MS = 60_000

/** Refreshes when the catalog is still static or older than maxAgeMs. Concurrent callers share one load. */
export const ensureFreshCatalog = async (loader: () => Promise<Vehicle[]>, maxAgeMs = 5 * 60_000) => {
  const isFresh = source === 'database' && loadedAt !== null && Date.now() - Date.parse(loadedAt) < maxAgeMs
  // Don't hammer an unavailable database: serve the current catalog until the cool-down passes.
  const recentlyAttempted = Date.now() - lastAttemptAt < RETRY_AFTER_FAILURE_MS
  if (isFresh || (recentlyAttempted && !inFlight)) return
  if (!inFlight) {
    lastAttemptAt = Date.now()
    inFlight = refreshCatalog(loader).finally(() => {
      inFlight = null
    })
  }
  await inFlight
}

/** Test helper: restore the bundled static catalog. */
export const resetCatalogToStatic = () => {
  lastAttemptAt = 0
  replaceCatalog(staticVehicles, 'static')
  loadedAt = null
}
