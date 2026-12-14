import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'
import { scraperConfig } from './config.ts'
import { createLogger } from './logger.ts'
import { randomBetween, RetryableError, sleep, withRetry } from './retry.ts'

const log = createLogger('browser')

export class HttpError extends Error {
  readonly status: number

  constructor(url: string, status: number) {
    super(`HTTP ${status} for ${url}`)
    this.name = 'HttpError'
    this.status = status
  }
}

/** 4xx (other than 408/429) are permanent; everything else is worth retrying. */
const isRetryable = (error: unknown) =>
  !(error instanceof HttpError) || error.status === 408 || error.status === 429 || error.status >= 500

export type ScraperSession = {
  browser: Browser
  context: BrowserContext
  /** GET a JSON endpoint through the browser context (shares the site's cookies). */
  fetchJson: <T>(url: string) => Promise<T>
  /** GET any text resource (e.g. Scene7 JSONP) with the same politeness and retries. */
  fetchText: (url: string) => Promise<string>
  /** Open a page with polite delay + retries. Caller must close the page. */
  openPage: (url: string, waitForSelector?: string, viewport?: { width: number; height: number }) => Promise<Page>
  close: () => Promise<void>
}

let lastRequestAt = 0

/** Waits a random 'polite' interval since the previous request to the site. */
const politeDelay = async () => {
  const { min, max } = scraperConfig.politeDelayMs
  const target = randomBetween(min, max)
  const elapsed = Date.now() - lastRequestAt
  if (lastRequestAt > 0 && elapsed < target) {
    await sleep(target - elapsed)
  }
  lastRequestAt = Date.now()
}

const retryOptions = (label: string) => ({
  ...scraperConfig.retry,
  shouldRetry: isRetryable,
  onRetry: ({ attempt, delayMs, error }: { attempt: number; delayMs: number; error: unknown }) =>
    log.warn('retrying', { label, attempt, delayMs, error }),
})

export const launchSession = async (): Promise<ScraperSession> => {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    userAgent: scraperConfig.userAgent,
    locale: scraperConfig.locale,
    viewport: scraperConfig.viewport,
    extraHTTPHeaders: { 'Accept-Language': 'en-US,en;q=0.9' },
  })
  context.setDefaultNavigationTimeout(scraperConfig.timeouts.navigationMs)
  context.setDefaultTimeout(scraperConfig.timeouts.selectorMs)
  // tsx/esbuild wraps named inner functions in `__name(...)`; page scripts run in the
  // browser where that helper does not exist, so provide a no-op version.
  await context.addInitScript('globalThis.__name = globalThis.__name || ((fn) => fn)')

  const openPage = async (url: string, waitForSelector?: string, viewport?: { width: number; height: number }) =>
    withRetry(async () => {
      await politeDelay()
      const page = await context.newPage()
      try {
        if (viewport) {
          await page.setViewportSize(viewport)
        }
        // "networkidle" never fires on this site (analytics beacons), so wait for DOM + a selector.
        const response = await page.goto(url, { waitUntil: 'domcontentloaded' })
        const status = response?.status() ?? 0
        if (status >= 400) {
          throw new HttpError(url, status)
        }
        if (waitForSelector) {
          await page.waitForSelector(waitForSelector, { state: 'attached' })
        }
        return page
      } catch (error) {
        await saveFailureArtifacts(page, url)
        await page.close().catch(() => undefined)
        throw error
      }
    }, retryOptions(url))

  /** One GET attempt; callers wrap it in withRetry. */
  const getTextOnce = async (url: string): Promise<string> => {
    await politeDelay()
    const response = await context.request.get(url, {
      timeout: scraperConfig.timeouts.apiMs,
      headers: { Accept: 'application/json, text/plain, */*', Referer: scraperConfig.warmupUrl },
    })
    if (response.status() === 429) {
      const retryAfter = Number(response.headers()['retry-after'])
      throw new RetryableError(`HTTP 429 for ${url}`, Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined)
    }
    if (!response.ok()) {
      throw new HttpError(url, response.status())
    }
    return response.text()
  }

  const fetchText = async (url: string): Promise<string> => withRetry(() => getTextOnce(url), retryOptions(url))

  const fetchJson = async <T>(url: string): Promise<T> =>
    withRetry(async () => {
      const text = await getTextOnce(url)
      try {
        return JSON.parse(text) as T
      } catch {
        // Bot protection pages come back as HTML with a 200; treat as transient.
        throw new RetryableError(`Non-JSON response from ${url}: ${text.slice(0, 120)}`)
      }
    }, retryOptions(url))

  // Warm up: load the home page once so the context holds the same cookies a visitor would.
  try {
    const page = await openPage(scraperConfig.warmupUrl)
    await page.close()
  } catch (error) {
    log.warn('warmup failed; continuing with API calls anyway', { error })
  }

  return {
    browser,
    context,
    fetchJson,
    fetchText,
    openPage,
    close: async () => {
      await context.close().catch(() => undefined)
      await browser.close().catch(() => undefined)
    },
  }
}

const safeFileName = (value: string) => value.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 120)

/** Screenshot + HTML of a failing page, uploaded by the GitHub workflow on failure. */
export const saveFailureArtifacts = async (page: Page, label: string) => {
  try {
    const dir = join(scraperConfig.artifactsDir, 'failures')
    await mkdir(dir, { recursive: true })
    const base = join(dir, `${Date.now()}_${safeFileName(label)}`)
    await page.screenshot({ path: `${base}.png`, fullPage: false, timeout: 10_000 })
    await writeFile(`${base}.html`, await page.content(), 'utf8')
  } catch (error) {
    log.warn('could not save failure artifacts', { label, error })
  }
}
