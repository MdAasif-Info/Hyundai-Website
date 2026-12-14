import type { ScraperSession } from '../browser.ts'
import { scraperConfig } from '../config.ts'
import { createLogger } from '../logger.ts'
import type { FuelType, ScrapedTrim } from '../types.ts'
import type { TrimFuelType } from '../../src/data/hyundaiData.ts'
import type { RawSmartSenseCard, SafetyTableRow } from './smartSense.ts'

const log = createLogger('extract.modelPage')

/** A trim card as shown in the model page's "Trim walkthrough". */
export type SiteTrim = {
  name: string
  fuelType: string
  description: string
  price: string
  swatches: string[]
  keySpecs: string[]
}

export type ModelPageContent = {
  heroVideoUrl?: string
  heroPosterUrl?: string
  heroImageUrl?: string
  siteTrims: SiteTrim[]
  /** Raw SmartSense carousel cards and specs-table rows; see smartSense.ts. */
  smartSenseCards: RawSmartSenseCard[]
  safetyTable: SafetyTableRow[]
}

type RawVideo = { asset: string; videoServerUrl: string; imageServerUrl: string }

type Scene7Rendition = { v?: { id?: string; dy?: string | number; suffix?: string } }
type Scene7Set = { set?: { type?: string; item?: Scene7Rendition | Scene7Rendition[] } }

const protocolRelative = (url: string) => (url.startsWith('//') ? `https:${url}` : url)

const cleanText = (value: string) => value.replace(/[\u2060\u00a0]/g, ' ').replace(/\s+/g, ' ').trim()

/** `/*jsonp*\/s7jsonResponse({...},"");` -> `{...}` */
export const parseScene7Jsonp = (text: string): Scene7Set | null => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1)) as Scene7Set
  } catch {
    return null
  }
}

/** Picks the tallest MP4 rendition that is not taller than `maxHeight` (falls back to the smallest). */
export const pickRenditionId = (set: Scene7Set | null, maxHeight: number) => {
  const raw = set?.set?.item
  const items = (Array.isArray(raw) ? raw : raw ? [raw] : [])
    .map((item) => ({ id: item.v?.id, height: Number(item.v?.dy), suffix: item.v?.suffix }))
    .filter((item): item is { id: string; height: number; suffix: string | undefined } =>
      Boolean(item.id) && Number.isFinite(item.height) && (item.suffix ?? 'mp4') === 'mp4',
    )
    .sort((a, b) => b.height - a.height)
  return (items.find((item) => item.height <= maxHeight) ?? items[items.length - 1])?.id
}

const fuelLabels: Record<FuelType, TrimFuelType> = {
  gas: 'Gas',
  hybrid: 'Hybrid',
  'plug-in hybrid': 'Plug-in Hybrid',
  electric: 'Electric',
}

export const toTrimFuelType = (value: string | undefined): TrimFuelType | undefined => {
  const text = (value ?? '').toLowerCase()
  if (/plug-in|phev/.test(text)) return 'Plug-in Hybrid'
  if (/hybrid/.test(text)) return 'Hybrid'
  if (/electric|\bev\b/.test(text)) return 'Electric'
  if (/gas/.test(text)) return 'Gas'
  return undefined
}

const normalizeTrimName = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(hybrid|plug-in|phev|hev|awd|fwd|rwd)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** `linear-gradient(148deg, rgb(76, 78, 81) 50%, …)` -> `rgb(76, 78, 81)` */
export const swatchColor = (background: string) => background.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}\b/i)?.[0]

/**
 * The hero video when the page has one; otherwise a feature clip that belongs to this
 * model (asset names carry the model, e.g. "2026-palisade-…-cargo-animation").
 * Lifestyle/feature clips only: SmartSense safety demos (sensor graphics) make a poor hero,
 * so a page that only has those falls back to its hero photo.
 */
export const chooseVideo = <T extends { asset: string }>(hero: T | null, pageVideos: T[], slug: string): T | null => {
  if (hero?.asset) return hero
  const base = slug.replace(/-(plug-in-hybrid|hybrid|hev|phev|n)$/, '')
  const tokens = [...new Set([base, base.replace(/-\d+$/, '')])]
  return (
    pageVideos.find((video) => {
      const asset = video.asset.toLowerCase()
      return tokens.some((token) => asset.includes(token)) && !asset.includes('smartsense')
    }) ?? null
  )
}

/** Picks the widest image among responsive <source>/<img> candidates (by `wid=`). */
export const pickLargestImage = (candidates: string[]) => {
  const urls = candidates
    .flatMap((candidate) => candidate.split(','))
    .map((entry) => entry.trim().split(/\s+/)[0])
    .filter((url) => /^(https?:)?\/\//.test(url))
  const width = (url: string) => Number(url.match(/[?&]wid=(\d+)/)?.[1] ?? 0)
  const best = urls.sort((a, b) => width(b) - width(a))[0]
  return best ? protocolRelative(best) : undefined
}

/**
 * Enriches the API trims (the source of truth for which trims exist and their price)
 * with the model page's own copy: description, key specifications and paint swatches.
 * The page lists every powertrain of the nameplate (TUCSON shows gas, hybrid and
 * plug-in cards), so only cards of the vehicle's own fuel type are considered.
 */
export const mergeSiteTrims = (apiTrims: ScrapedTrim[], siteTrims: SiteTrim[], fuelType: FuelType): ScrapedTrim[] => {
  const ownFuel = fuelLabels[fuelType]
  const sameFuel = siteTrims.filter((trim) => {
    const label = toTrimFuelType(trim.fuelType)
    return !label || label === ownFuel
  })
  const byName = new Map(sameFuel.map((trim) => [normalizeTrimName(trim.name), trim]))

  return apiTrims.map((trim) => {
    const site = byName.get(normalizeTrimName(trim.name))
    if (!site) {
      return { ...trim, fuelType: ownFuel }
    }
    return {
      ...trim,
      fuelType: ownFuel,
      description: site.description || undefined,
      keySpecs: site.keySpecs.length > 0 ? site.keySpecs : trim.keySpecs,
      swatches: site.swatches.length > 0 ? site.swatches : undefined,
    }
  })
}

/**
 * Reads the model page: hero video (resolved to a progressive MP4 the app can play
 * in a plain <video>) and the trim walkthrough cards. Throws only when the page
 * cannot be loaded; a missing component just yields empty fields.
 */
export const scrapeModelPage = async (session: ScraperSession, slug: string): Promise<ModelPageContent> => {
  const { selectors } = scraperConfig
  const url = scraperConfig.pages.model(slug)
  const page = await session.openPage(url)

  try {
    // Trim cards are rendered client-side; give them a moment but do not fail without them.
    await page.waitForSelector(selectors.trimSlide, { state: 'attached', timeout: scraperConfig.timeouts.selectorMs }).catch(() => undefined)

    const heroVideo = await page
      .$eval(selectors.modelHeroVideo, (node) => ({
        asset: node.getAttribute('data-asset') ?? '',
        videoServerUrl: node.getAttribute('data-videoserverurl') ?? '',
        imageServerUrl: node.getAttribute('data-serverurl') ?? '',
      }))
      .catch(() => null as RawVideo | null)
    const pageVideos = await page.$$eval(selectors.modelPageVideo, (nodes) =>
      nodes.map((node) => ({
        asset: node.getAttribute('data-asset') ?? '',
        videoServerUrl: node.getAttribute('data-videoserverurl') ?? '',
        imageServerUrl: node.getAttribute('data-serverurl') ?? '',
      })),
    )
    const heroImageCandidates = await page.$$eval(selectors.modelHeroImage, (nodes) =>
      nodes.map((node) => node.getAttribute('srcset') || node.getAttribute('src') || '').filter(Boolean),
    )

    const rawTrims = await page.$$eval(
      selectors.trimSlide,
      (nodes, sel) =>
        nodes.map((node) => ({
          name: node.getAttribute('data-trim') || node.querySelector(sel.trimName)?.textContent || '',
          fuelType: node.getAttribute('data-fuel-type') || '',
          description: node.querySelector(sel.trimDescription)?.textContent || '',
          price: node.querySelector(sel.trimPrice)?.textContent || '',
          swatches: [...node.querySelectorAll<HTMLElement>(sel.trimSwatch)].map((swatch) => swatch.style.background || ''),
          keySpecs: [...node.querySelectorAll(sel.trimSpec)].map((item) => {
            // Spec items embed hidden legal tooltips; read only the visible label.
            const copy = item.cloneNode(true) as Element
            copy.querySelectorAll(sel.trimSpecHidden).forEach((hidden) => hidden.remove())
            return copy.textContent || ''
          }),
        })),
      selectors,
    )

    // The carousel can clone slides; keep the first card per fuel type + name.
    const seen = new Set<string>()
    const siteTrims: SiteTrim[] = []
    for (const raw of rawTrims) {
      const name = cleanText(raw.name)
      const key = `${raw.fuelType}|${name}`.toLowerCase()
      if (!name || seen.has(key)) continue
      seen.add(key)
      siteTrims.push({
        name,
        fuelType: cleanText(raw.fuelType),
        description: cleanText(raw.description),
        price: cleanText(raw.price),
        swatches: [...new Set(raw.swatches.map(swatchColor).filter((color): color is string => Boolean(color)))],
        keySpecs: raw.keySpecs.map(cleanText).filter(Boolean),
      })
    }

    // SmartSense cards are lazy-rendered into a carousel; read every slide, visible or not.
    // Most carousels have a "Hyundai SmartSense" heading; some (VENUE, SONATA Hybrid) are
    // recognised by their card titles instead.
    const smartSenseCards = await page.$$eval(
      selectors.smartSenseContainer,
      (containers, sel) => {
        const titlesOf = (node: Element) => [...node.querySelectorAll(sel.smartSenseTitle)].map((title) => title.textContent ?? '')
        const looksLikeSmartSense = (node: Element) =>
          titlesOf(node).filter((title) => /collision-avoidance|lane (keeping|following) assist|smart cruise control|blind-spot/i.test(title)).length >= 2
        const container =
          containers.find((node) => /smartsense/i.test(node.querySelector(sel.smartSenseHeading)?.textContent ?? '')) ??
          containers.find(looksLikeSmartSense)
        if (!container) return []
        return [...container.querySelectorAll(sel.smartSenseSlide)].map((slide) => {
          const description = slide.querySelector(sel.smartSenseDescription)?.cloneNode(true) as Element | undefined
          description?.querySelectorAll(sel.trimSpecHidden).forEach((hidden) => hidden.remove())
          return {
            title: slide.querySelector(sel.smartSenseTitle)?.textContent ?? '',
            description: description?.textContent ?? '',
            image: slide.querySelector(sel.smartSenseImage)?.getAttribute('src') ?? '',
          }
        })
      },
      selectors,
    )

    // Specs table: only the rows under the "SmartSense" sub-heading (the next group is general "Safety").
    const safetyTable = await page.$$eval(
      selectors.safetyTableContent,
      (groups, sel) => {
        const group = groups.find((node) =>
          [...node.querySelectorAll(sel.safetyTableSubTitle)].some((title) => /smartsense/i.test(title.textContent ?? '')),
        )
        if (!group) return []
        const rows: Array<{ name: string; values: Array<{ column: string; value: string }> }> = []
        let inSmartSense = false
        for (const node of group.querySelectorAll(`${sel.safetyTableSubTitle}, ${sel.safetyTableRow}`)) {
          if (node.matches(sel.safetyTableSubTitle)) {
            inSmartSense = /smartsense/i.test(node.textContent ?? '')
          } else if (inSmartSense) {
            rows.push({
              name: node.querySelector(sel.safetyTableFeature)?.textContent ?? '',
              values: [...node.querySelectorAll(sel.safetyTableValue)].map((cell) => ({
                column: cell.getAttribute('data-sa-col') ?? '',
                value: cell.textContent ?? '',
              })),
            })
          }
        }
        return rows
      },
      selectors,
    )

    const content: ModelPageContent = {
      siteTrims,
      heroImageUrl: pickLargestImage(heroImageCandidates),
      smartSenseCards,
      safetyTable: safetyTable.map((row) => ({
        name: cleanText(row.name),
        values: row.values.map((entry) => ({ column: entry.column.trim(), value: cleanText(entry.value) })),
      })),
    }
    const video = chooseVideo(heroVideo, pageVideos, slug)

    if (video?.asset && video.videoServerUrl) {
      const videoServer = protocolRelative(video.videoServerUrl)
      const imageServer = protocolRelative(video.imageServerUrl || video.videoServerUrl.replace('/is/content/', '/is/image/'))
      let videoId: string | undefined = video.asset
      if (/-AVS$/i.test(video.asset)) {
        // Adaptive sets only stream via DASH/HLS; resolve them to one progressive MP4 rendition.
        try {
          const set = parseScene7Jsonp(await session.fetchText(scraperConfig.api.videoSet(imageServer, video.asset)))
          videoId = pickRenditionId(set, scraperConfig.heroVideoMaxHeight)
        } catch (error) {
          log.warn('hero video set lookup failed', { slug, asset: video.asset, error })
          videoId = undefined
        }
      }
      if (videoId) {
        content.heroVideoUrl = `${videoServer}${videoId}`
        // Scene7 serves a still frame of a video under the image server with the base asset name.
        content.heroPosterUrl = `${imageServer}${video.asset.replace(/-AVS$/i, '')}?wid=1920&fmt=webp&qlt=80`
      }
    }

    log.info('model page read', {
      slug,
      trims: siteTrims.length,
      heroVideo: content.heroVideoUrl ? (video === heroVideo ? 'hero' : 'feature clip') : 'none',
      heroImage: Boolean(content.heroImageUrl),
      smartSenseCards: smartSenseCards.length,
      safetyTableRows: content.safetyTable.length,
    })
    return content
  } finally {
    await page.close().catch(() => undefined)
  }
}
