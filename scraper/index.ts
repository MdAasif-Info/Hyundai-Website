/**
 * Entry point: `npm run scrape` (add `-- --dry-run` to scrape and diff without writing).
 *
 * Environment is loaded *before* importing the pipeline because config modules
 * read process.env at import time. In GitHub Actions there is no .env file;
 * variables come from repository secrets instead.
 */
import { existsSync } from 'node:fs'

if (existsSync('.env')) {
  process.loadEnvFile('.env')
}

const { main } = await import('./run.ts')
process.exitCode = await main(process.argv.slice(2))
