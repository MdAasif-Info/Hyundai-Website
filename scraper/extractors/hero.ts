import { createHash } from 'node:crypto'
import type { Page } from 'playwright'
import type { ScraperSession } from '../browser.ts'
import { scraperConfig } from '../config.ts'
import { createLogger } from '../logger.ts'
import type { HeroSlideOffer, ScrapedHeroSlide } from '../types.ts'
import type { AttemptLog } from './vehicles.ts'

const log = createLogger('extract.hero')

/** Raw text/attributes read from one slide in the browser. */
export type RawHeroSlide = {
  className: string
  background: string
  eyebrow: string
  headline: string
  subhead: string
  body: string
  offers: HeroSlideOffer[]
  ctaLabel: string
  ctaHref: string
  legal: string
}

export type HeroScrapeResult = {
  slides: ScrapedHeroSlide[]
  /** False when the homepage could not be read; existing slides are then left untouched. */
  complete: boolean
  attempts: AttemptLog[]
}

const clean = (value: string) => value.replace(/\u2060/g, '').replace(/\s+/g, ' ').trim()

const absoluteUrl = (value: string) => {
  if (!value) return ''
  if (value.startsWith('//')) return `https:${value}`
  if (value.startsWith('/')) return `${scraperConfig.baseUrl}${value}`
  return value
}

/** `url("//s7d1.scene7.com/...")` -> `https://s7d1.scene7.com/...` */
export const parseBackgroundUrl = (value: string) => {
  const match = value.match(/url\((['"]?)(.*?)\1\)/)
  return match ? absoluteUrl(match[2]) : ''
}

/**
 * Stable identity of a slide: its call to action plus its title, not its image (images get
 * re-cropped) or long copy (mobile copy is sometimes shorter). Subhead is only a fallback.
 */
const slideKey = (raw: RawHeroSlide) =>
  createHash('sha256')
    .update(
      [raw.ctaHref, raw.eyebrow, raw.headline, raw.ctaHref ? '' : raw.subhead.slice(0, 60)]
        .map((part) => clean(part).toLowerCase())
        .join('|'),
    )
    .digest('hex')
    .slice(0, 24)

/** Turns raw slides into records, removing Swiper's loop duplicates. Exported for unit tests. */
export const normalizeHeroSlides = (desktop: RawHeroSlide[], mobile: RawHeroSlide[] = []): ScrapedHeroSlide[] => {
  const mobileImageByKey = new Map(mobile.map((raw) => [slideKey(raw), parseBackgroundUrl(raw.background)]))
  const seen = new Set<string>()
  const slides: ScrapedHeroSlide[] = []

  for (const raw of desktop) {
    const desktopImageUrl = parseBackgroundUrl(raw.background)
    // Image-only slides (text baked into the image) are kept when they link somewhere.
    const hasContent = Boolean(raw.headline || raw.eyebrow || raw.subhead || raw.offers.length || raw.ctaHref)
    const id = slideKey(raw)
    if (!desktopImageUrl || !hasContent || seen.has(id)) continue
    seen.add(id)

    slides.push({
      id,
      position: slides.length,
      variant: /offer/.test(raw.className) || raw.offers.length > 0 ? 'offer' : 'standard',
      eyebrow: clean(raw.eyebrow) || null,
      headline: clean(raw.headline) || null,
      subhead: clean(raw.subhead) || null,
      body: clean(raw.body) || null,
      offers: raw.offers.map((offer) => ({ amount: clean(offer.amount), details: clean(offer.details) })).filter((offer) => offer.amount),
      ctaLabel: clean(raw.ctaLabel) || null,
      ctaHref: raw.ctaHref ? absoluteUrl(raw.ctaHref) : null,
      desktopImageUrl,
      mobileImageUrl: mobileImageByKey.get(id) || null,
      legal: clean(raw.legal) || null,
      sourceUrl: scraperConfig.pages.home,
    })
  }

  return slides
}

/** Reads every slide's visible content. Hidden elements (display:none) and tooltip popups are ignored. */
const readRawSlides = async (page: Page): Promise<RawHeroSlide[]> =>
  page.$$eval(
    scraperConfig.selectors.heroSlide,
    (nodes, sel) => {
      const isHidden = (element: Element, root: Element) => {
        for (let current: Element | null = element; current && current !== root.parentElement; current = current.parentElement) {
          if (getComputedStyle(current).display === 'none') return true
        }
        return false
      }
      const text = (root: Element, selector: string, includeHidden = false) => {
        const element = root.querySelector(selector)
        if (!element || (!includeHidden && isHidden(element, root))) return ''
        const copy = element.cloneNode(true) as Element
        copy.querySelectorAll('.modal-temp-content, .tooltip-content, .sticky-icon-wrap, svg').forEach((node) => node.remove())
        copy.querySelectorAll('br').forEach((node) => node.replaceWith(' '))
        return copy.textContent ?? ''
      }

      return nodes.map((node) => {
        const button = node.querySelector<HTMLAnchorElement>(sel.heroButton)
        return {
          className: node.className,
          background: (node.querySelector(sel.heroBackground) as HTMLElement | null)?.style.backgroundImage ?? '',
          eyebrow: text(node, sel.heroEyebrow),
          headline: text(node, sel.heroHeadline),
          subhead: text(node, sel.heroSubhead),
          body: text(node, sel.heroBody),
          offers: [...node.querySelectorAll(sel.heroOffer)].map((offer) => ({
            amount: text(offer, sel.heroOfferAmount),
            details: text(offer, sel.heroOfferDetails),
          })),
          ctaLabel: button ? text(node, sel.heroButton) : '',
          ctaHref: button?.getAttribute('href') ?? '',
          // Disclaimers are collapsed on the site until hovered, but must still be shown.
          legal: text(node, sel.heroLegal, true),
        }
      })
    },
    scraperConfig.selectors,
  )

const readAtViewport = async (session: ScraperSession, viewport: { width: number; height: number }) => {
  const page = await session.openPage(scraperConfig.pages.home, scraperConfig.selectors.heroSlide, viewport)
  try {
    // Swiper sets each background image after it initialises.
    await page.waitForFunction(
      (sel) => [...document.querySelectorAll(sel)].some((element) => (element as HTMLElement).style.backgroundImage),
      `${scraperConfig.selectors.heroSlide} ${scraperConfig.selectors.heroBackground}`,
      { timeout: scraperConfig.timeouts.selectorMs },
    )
    return await readRawSlides(page)
  } finally {
    await page.close().catch(() => undefined)
  }
}

export const scrapeHeroSlides = async (session: ScraperSession): Promise<HeroScrapeResult> => {
  const attempts: AttemptLog[] = []
  const url = scraperConfig.pages.home

  let desktop: RawHeroSlide[]
  try {
    desktop = await readAtViewport(session, scraperConfig.heroViewports.desktop)
    attempts.push({ url: `${url} (desktop hero)`, ok: true })
  } catch (error) {
    attempts.push({ url: `${url} (desktop hero)`, ok: false, error: String(error) })
    log.error('homepage hero failed', { error })
    return { slides: [], complete: false, attempts }
  }

  // Mobile crops are a nice-to-have: on failure the desktop image is used everywhere.
  let mobile: RawHeroSlide[] = []
  try {
    mobile = await readAtViewport(session, scraperConfig.heroViewports.mobile)
    attempts.push({ url: `${url} (mobile hero)`, ok: true })
  } catch (error) {
    log.warn('mobile hero images unavailable; using desktop images', { error })
  }

  const slides = normalizeHeroSlides(desktop, mobile)
  log.info('hero slides extracted', { count: slides.length, offerSlides: slides.filter((s) => s.variant === 'offer').length })
  return { slides, complete: slides.length >= scraperConfig.safety.minHeroSlides, attempts }
}
