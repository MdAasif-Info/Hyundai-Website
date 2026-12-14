import type { Vehicle } from '../../src/data/hyundaiData.ts'

/**
 * Hyundai SmartSense features for the vehicle detail page's safety section.
 *
 * Sources on each model page (hyundaiusa.com/us/en/vehicles/<slug>):
 * - the "Hyundai SmartSense" card carousel: name, description, illustration;
 * - the "Safety/SmartSense" specs table: per-trim availability, no descriptions.
 * Most pages have both. A few (e.g. PALISADE) only have the table; their features are
 * built from it, borrowing descriptions and images from other models' carousels.
 */

export type SafetyFeature = NonNullable<Vehicle['safetyFeatures']>[number]

/** One card of the SmartSense carousel, as read from the DOM. */
export type RawSmartSenseCard = { title: string; description: string; image: string }

/** One row of the specs table's SmartSense group. `column` is the `data-sa-col` value ("PALISADE_RA_Limited"). */
export type SafetyTableRow = { name: string; values: Array<{ column: string; value: string }> }

type Availability = SafetyFeature['availability']

const cleanText = (value: string) => value.replace(/[\u2060\u00a0]/g, ' ').replace(/\s+/g, ' ').trim()

const protocolRelative = (url: string) => (url.startsWith('//') ? `https:${url}` : url)

const toSlug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '')

const joinList = (items: string[]) =>
  items.length <= 2 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/**
 * Keys used to recognise the same feature under slightly different names, e.g.
 * "Forward Collision-Avoidance Assist (FCA)" and "… with Car/Ped/Cyclist Detection (FCA-Ped)".
 */
export const featureKeys = (name: string) => {
  const cleaned = cleanText(name)
  const abbreviation = cleaned.match(/\(([^)]+)\)\s*$/)?.[1]
  const baseName = cleaned.split(/\s+(?:with|w\/)\s+|\s+[–-]\s+|\s*\(/i)[0]
  return [
    abbreviation ? compact(abbreviation) : '',
    abbreviation ? compact(abbreviation.split('-')[0]) : '',
    compact(cleaned),
    compact(baseName),
  ].filter((key, index, keys) => key.length > 1 && keys.indexOf(key) === index)
}

const availabilityPrefixes: Array<{ pattern: RegExp; availability: Availability; keepSentence: boolean }> = [
  { pattern: /^standard(?: on all trims)?\.\s*/i, availability: 'standard_all_trims', keepSentence: false },
  { pattern: /^(?:available|optional)\.\s*/i, availability: 'optional', keepSentence: false },
  { pattern: /^standard on [^.]+\.?/i, availability: 'standard_select_trims', keepSentence: true },
  { pattern: /^(?:available|optional) on [^.]+\.?/i, availability: 'optional', keepSentence: true },
]

/** Drops a leading "Standard on …" / "Available …" sentence (it belongs to another model). */
const stripAvailabilitySentence = (description: string) =>
  description.replace(/^(?:standard|available|optional)(?: on [^.]+)?\.\s*/i, '')

/** Columns of the specs table that belong to this model ("PALISADE Hybrid_A_SEL" for PALISADE Hybrid). */
const columnsForModel = (row: SafetyTableRow, modelName: string) => {
  const columns = row.values.filter((entry) => entry.column.split('_')[0].trim() !== '')
  const own = columns.filter((entry) => entry.column.split('_')[0].trim().toLowerCase() === modelName.trim().toLowerCase())
  return own.length > 0 ? own : columns
}

const trimOfColumn = (column: string) => column.split('_').slice(2).join('_').trim()

/** Availability of one table row for a model, or null when it is not offered on that model. */
export const availabilityFromTable = (row: SafetyTableRow, modelName: string) => {
  const columns = columnsForModel(row, modelName)
  if (columns.length === 0) return null
  const isStandard = (value: string) => /^standard/i.test(value.trim())
  const isOptional = (value: string) => /\b(available|optional|package)\b/i.test(value) && !/not available/i.test(value)

  const standard = columns.filter((entry) => isStandard(entry.value))
  if (standard.length === columns.length) {
    return { availability: 'standard_all_trims' as const, standardTrims: [] as string[] }
  }
  if (standard.length > 0) {
    const trims = [...new Set(standard.map((entry) => trimOfColumn(entry.column)).filter(Boolean))]
    return { availability: 'standard_select_trims' as const, standardTrims: trims }
  }
  if (columns.some((entry) => isOptional(entry.value))) {
    return { availability: 'optional' as const, standardTrims: [] as string[] }
  }
  return null
}

const findTableRow = (table: SafetyTableRow[], name: string) => {
  const keys = new Set(featureKeys(name))
  return table.find((row) => featureKeys(row.name).some((key) => keys.has(key)))
}

/**
 * Carousel cards -> features. Availability comes from the card's own wording
 * ("Standard.", "Standard on Limited.", "Available."); cards without it use the specs table.
 * Single-trim models (the N cars) have no table: a listed feature is standard on that trim.
 */
export const parseSmartSenseCards = (
  cards: RawSmartSenseCard[],
  table: SafetyTableRow[],
  modelName: string,
  trimCount = 0,
): SafetyFeature[] => {
  const seen = new Set<string>()
  const features: SafetyFeature[] = []

  for (const card of cards) {
    const name = cleanText(card.title)
    const text = cleanText(card.description)
    const slug = toSlug(name)
    if (!name || !text || seen.has(slug)) continue
    seen.add(slug)

    const prefix = availabilityPrefixes.find((entry) => entry.pattern.test(text))
    let availability: Availability | undefined = prefix?.availability
    const description = prefix && !prefix.keepSentence ? text.replace(prefix.pattern, '') : text

    if (!availability) {
      const row = findTableRow(table, name)
      availability =
        (row && availabilityFromTable(row, modelName)?.availability) ||
        (trimCount === 1 ? 'standard_all_trims' : 'standard_select_trims')
    }

    features.push({ slug, name, description, availability, imageUrl: card.image ? protocolRelative(card.image) : undefined })
  }
  return features
}

/** Every carousel feature seen this run, by its recognition keys (first one wins). */
export const buildSafetyLibrary = (featureLists: SafetyFeature[][]) => {
  const library = new Map<string, SafetyFeature>()
  for (const features of featureLists) {
    for (const feature of features) {
      for (const key of featureKeys(feature.name)) {
        if (!library.has(key)) library.set(key, feature)
      }
    }
  }
  return library
}

/** Specs-table rows -> features, for model pages without a SmartSense carousel. */
export const featuresFromSafetyTable = (
  table: SafetyTableRow[],
  modelName: string,
  library: Map<string, SafetyFeature>,
): SafetyFeature[] => {
  const seen = new Set<string>()
  const features: SafetyFeature[] = []

  for (const row of table) {
    const name = cleanText(row.name)
    const slug = toSlug(name)
    const offered = availabilityFromTable(row, modelName)
    if (!name || !offered || seen.has(slug)) continue
    seen.add(slug)

    const match = featureKeys(name).map((key) => library.get(key)).find(Boolean)
    const trimSentence = offered.standardTrims.length > 0 ? `Standard on ${joinList(offered.standardTrims)}.` : ''
    const borrowed = match ? stripAvailabilitySentence(match.description) : ''
    const description =
      [trimSentence, borrowed].filter(Boolean).join(' ') ||
      (offered.availability === 'optional' ? 'Available on select trims.' : 'Standard on all trims.')

    features.push({ slug, name, description, availability: offered.availability, imageUrl: match?.imageUrl })
  }
  return features
}
