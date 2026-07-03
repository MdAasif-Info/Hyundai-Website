import { closePool, ingestVehicleCatalog } from '../storage.js'

try {
  const result = await ingestVehicleCatalog()
  console.log(JSON.stringify(result, null, 2))
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  await closePool()
}
