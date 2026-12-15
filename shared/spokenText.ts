/**
 * Turns an assistant chat reply into short, natural text for text-to-speech.
 *
 * Chat replies are written for the screen: bullet lists, spec tables and a
 * "As you see on the left side: … Top match: …" block. Read aloud word for word
 * they are long and robotic, so the spoken version keeps the first paragraph,
 * mentions what is on screen and the top match, and fixes pronunciation of
 * ALL-CAPS model names and units. Shared so any client (web, mobile, voice) can use it.
 */

const SUGGESTION_BLOCK_MARKER = 'As you see on the left side:'
const MAX_SPOKEN_CHARS = 450

/** All-caps tokens that are real acronyms and must stay spelled out. */
const ACRONYMS = new Set([
  'SUV', 'AWD', 'FWD', 'RWD', 'MPG', 'APR', 'MSRP', 'USA', 'EPA', 'EV', 'HTRAC', 'HDA', 'LKA', 'LFA', 'BVM', 'SVM',
  'FCA', 'SCC', 'RSPA', 'DAW', 'BCW', 'BCA', 'RCCA', 'HBA', 'SEA', 'ROA', 'AROA', 'PCA', 'PDW', 'FAW', 'NSCC', 'SEL',
  'XRT', 'CVT', 'DCT', 'GDI', 'MPI', 'LED', 'USB', 'PHEV', 'HEV', 'BEV', 'ZIP', 'OK', 'SE', 'TV',
])

/** Names that are not plain title case when spoken. */
const NAME_FIXES: Array<[RegExp, string]> = [
  [/\bSANTA FE\b/g, 'Santa Fe'],
  [/\bSANTA CRUZ\b/g, 'Santa Cruz'],
  [/\bIONIQ\b/g, 'Ioniq'],
  [/\bHeyHyundai\b/g, 'Hey Hyundai'],
]

const titleCase = (word: string) => word.charAt(0) + word.slice(1).toLowerCase()

/** "TUCSON" -> "Tucson" so TTS says the name instead of spelling letters; acronyms stay. */
const fixPronunciation = (text: string) => {
  let result = text
  for (const [pattern, replacement] of NAME_FIXES) result = result.replace(pattern, replacement)
  return result
    .replace(/\b[A-Z]{3,}\b/g, (word) => (ACRONYMS.has(word) ? word : titleCase(word)))
    .replace(/(\d)\s?hp\b/gi, '$1 horsepower')
    .replace(/\blb-ft\b/gi, 'pound-feet')
    .replace(/\bcu\.? ?ft\b/gi, 'cubic feet')
    .replace(/\bw\/\s?/gi, 'with ')
    .replace(/\bvs\.?(?=\s)/gi, 'versus')
    .replace(/\s&\s/g, ' and ')
}

const stripMarkdown = (text: string) =>
  text
    .replace(/[*_`#>]+/g, '')
    .replace(/\s·\s/g, ', ')
    .replace(/[\u2013\u2014]/g, ', ')

const collapse = (text: string) => text.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim()

/** Cuts at the last full sentence that fits, so speech never stops mid-word. */
const limitLength = (text: string, maxChars: number) => {
  if (text.length <= maxChars) return text
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? []
  let result = ''
  for (const sentence of sentences) {
    if ((result + sentence).length > maxChars) break
    result += sentence
  }
  return result.trim() || `${text.slice(0, maxChars).replace(/\s+\S*$/, '')}.`
}

const describeSuggestionBlock = (block: string) => {
  // The chat only lists a few suggestions while the grid can show many more, so no count is spoken.
  const topMatch = block.match(/Top match:\s*(.+?)\s+starting at\s+(\$[\d,]+)/i)
  return topMatch ? `The top match is the ${topMatch[1].trim()}, starting at ${topMatch[2]}.` : ''
}

export const buildSpokenReply = (content: string) => {
  const markerIndex = content.indexOf(SUGGESTION_BLOCK_MARKER)
  const main = markerIndex >= 0 ? content.slice(0, markerIndex) : content
  const suggestionBlock = markerIndex >= 0 ? content.slice(markerIndex + SUGGESTION_BLOCK_MARKER.length) : ''

  const paragraphs = main.split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean)
  const lead = paragraphs[0] ?? ''
  // Spec lists and comparisons stay on screen; speech just points to them.
  const hasDetails = paragraphs.length > 1 || /\n\s*-\s/.test(lead)
  const leadText = lead
    .split('\n')
    .filter((line) => !/^\s*-\s/.test(line))
    .join(' ')

  const spoken = [
    leadText,
    hasDetails && !suggestionBlock ? "I've put the details on screen." : '',
    suggestionBlock ? describeSuggestionBlock(suggestionBlock) : '',
  ]
    .filter(Boolean)
    .join(' ')

  return limitLength(collapse(fixPronunciation(stripMarkdown(spoken))), MAX_SPOKEN_CHARS)
}
