import { SMALL_TALK_INTENT, type AgentTurnResponse } from '../../shared/agent.js'

/**
 * Conversational messages that are not a vehicle request ("hi", "thanks", "bye").
 * They get a friendly reply and starter suggestions instead of a planner turn, which
 * would otherwise answer "I could not map that to a site action yet." with random cars.
 * Only whole-message small talk matches: "hi, show me SUVs" still goes to the planner.
 */

export type SmallTalkKind = 'greeting' | 'wellbeing' | 'thanks' | 'farewell' | 'capabilities' | 'acknowledgement'

const GREETING = String.raw`(?:hi+|hello+|hey+|hiya|howdy|yo|greetings|namaste|hola|sup|what'?s up|good (?:morning|afternoon|evening|day))`
const ADDRESSEE = String.raw`(?: (?:there|heyhyundai|hey hyundai|hyundai|bot|team|buddy|friend|all|everyone))?`

const patterns: Array<{ kind: SmallTalkKind; pattern: RegExp }> = [
  { kind: 'wellbeing', pattern: new RegExp(String.raw`^(?:${GREETING}${ADDRESSEE} )?how (?:are|r) (?:you|u)(?: doing)?(?: today)?$`) },
  { kind: 'greeting', pattern: new RegExp(String.raw`^${GREETING}${ADDRESSEE}$`) },
  {
    kind: 'thanks',
    pattern: /^(?:(?:ok(?:ay)?|great|perfect|cool|awesome|nice) )?(?:thanks?|thank (?:you|u)|thx|ty|cheers|much appreciated|appreciate it)(?: (?:a lot|so much|very much|again))?$/,
  },
  { kind: 'farewell', pattern: /^(?:(?:ok(?:ay)?|thanks?) )?(?:bye+|goodbye|good bye|see (?:you|ya)(?: later)?|cya|good night|later|take care)$/ },
  {
    kind: 'capabilities',
    pattern: /^(?:who are you|what are you|help|help me|what can you do|what do you do|how can you help(?: me)?|what can i ask(?: you)?)$/,
  },
  { kind: 'acknowledgement', pattern: /^(?:ok(?:ay)?|k|cool|great|nice|awesome|alright|got it|sounds good|perfect|sure)$/ },
]

export const normalizeSmallTalk = (prompt: string) =>
  prompt
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const detectSmallTalk = (prompt: string): SmallTalkKind | null => {
  const normalized = normalizeSmallTalk(prompt)
  if (!normalized || normalized.split(' ').length > 8) return null
  return patterns.find((entry) => entry.pattern.test(normalized))?.kind ?? null
}

const CAPABILITIES =
  'I can show Hyundai models by body style, budget, seating or powertrain, compare vehicles side by side, find current offers, or guide you to the right Hyundai with a few quick questions.'

const replies: Record<SmallTalkKind, string> = {
  greeting: `Hello! How can I help you with your vehicle search today? ${CAPABILITIES}`,
  wellbeing: `I'm doing great, thanks for asking! How can I help you with your vehicle search today? ${CAPABILITIES}`,
  thanks: "You're welcome! Is there anything else I can help you find?",
  farewell: 'Thanks for stopping by! Come back anytime you want help finding your next Hyundai.',
  capabilities: `I'm HeyHyundai, your Hyundai shopping assistant. ${CAPABILITIES} What are you looking for?`,
  acknowledgement: 'Great! What would you like to look at next?',
}

export const SMALL_TALK_STARTER_PROMPTS = [
  'Guide me to the right Hyundai',
  'Show me SUVs under $40k',
  'Compare Tucson and Santa Fe',
  'Show me cars with 0% APR financing',
  'Which cars have 7 seats?',
]

export const buildSmallTalkResponse = (kind: SmallTalkKind, prompt: string, conversationId: string): AgentTurnResponse => ({
  ok: true,
  conversation_id: conversationId,
  intent: { type: SMALL_TALK_INTENT, query: prompt },
  ui_action: null,
  response: replies[kind],
  suggestions: SMALL_TALK_STARTER_PROMPTS,
  usage: null,
  tools_called: [],
  retrieval: { sql_vehicle_ids: [], semantic_vehicle_ids: [] },
  validation: { status: 'passed', retries: 0, errors: [] },
})
