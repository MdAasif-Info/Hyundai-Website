/**
 * `npm run scrape:discover`: opens each configured page in headless Chromium and
 * lists the JSON (XHR/fetch) responses it triggers. Use it when the site changes
 * to find the API endpoints to put in scraper/config.ts.
 * Output: console table + artifacts/discovery.json
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { scraperConfig } from './config.ts'

const extraUrls = process.argv.slice(2).filter((arg) => arg.startsWith('http'))
const urls = [scraperConfig.pages.vehicles, scraperConfig.pages.offers, ...extraUrls]

type Hit = { page: string; method: string; status: number; url: string; bytes: number; preview: string }

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ userAgent: scraperConfig.userAgent, locale: scraperConfig.locale })
const hits: Hit[] = []

for (const pageUrl of urls) {
  const page = await context.newPage()
  page.on('response', async (response) => {
    const type = response.headers()['content-type'] ?? ''
    if (!type.includes('json')) return
    try {
      const body = await response.text()
      hits.push({
        page: pageUrl,
        method: response.request().method(),
        status: response.status(),
        url: response.url(),
        bytes: body.length,
        preview: body.slice(0, 200),
      })
    } catch {
      // Body unavailable (e.g. redirects); ignore.
    }
  })

  try {
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: scraperConfig.timeouts.navigationMs })
    // Give client-side code time to call its APIs ("networkidle" never fires on this site).
    await page.waitForTimeout(10_000)
  } catch (error) {
    console.error(`Failed to load ${pageUrl}:`, error instanceof Error ? error.message : error)
  }
  await page.close()
}

await browser.close()

const ownSite = hits.filter((hit) => hit.url.startsWith(scraperConfig.baseUrl) && hit.bytes > 200)
console.table(ownSite.map(({ page, method, status, bytes, url }) => ({ page: page.replace(scraperConfig.baseUrl, ''), method, status, bytes, url: url.slice(0, 140) })))

await mkdir(scraperConfig.artifactsDir, { recursive: true })
await writeFile(join(scraperConfig.artifactsDir, 'discovery.json'), JSON.stringify(hits, null, 2))
console.log(`\n${hits.length} JSON responses saved to ${join(scraperConfig.artifactsDir, 'discovery.json')}`)
