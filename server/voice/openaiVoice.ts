import { VOICE_MAX_RECORDING_SECONDS, type VoiceConfigResponse } from '../../shared/voice.js'

/**
 * Server-side speech for the chat: OpenAI speech-to-text and text-to-speech.
 * The API key never leaves the server; the browser only sends audio or text.
 */

const OPENAI_BASE_URL = 'https://api.openai.com/v1'
const REQUEST_TIMEOUT_MS = 25_000

export const getVoiceSettings = () => ({
  apiKey: process.env.OPENAI_API_KEY,
  enabled: (process.env.VOICE_ENABLED ?? 'true').toLowerCase() !== 'false' && Boolean(process.env.OPENAI_API_KEY),
  sttModel: process.env.VOICE_STT_MODEL ?? 'gpt-4o-mini-transcribe',
  ttsModel: process.env.VOICE_TTS_MODEL ?? 'gpt-4o-mini-tts',
  ttsVoice: process.env.VOICE_TTS_VOICE ?? 'alloy',
})

export const getVoiceConfig = (): VoiceConfigResponse => ({
  enabled: getVoiceSettings().enabled,
  maxRecordingSeconds: VOICE_MAX_RECORDING_SECONDS,
})

export class VoiceUpstreamError extends Error {
  readonly status = 502

  constructor(message: string) {
    super(message)
    this.name = 'VoiceUpstreamError'
  }
}

/** Audio types MediaRecorder produces in current browsers, with the extension OpenAI expects. */
const AUDIO_EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
}

/** "audio/webm;codecs=opus" -> "audio/webm" */
export const baseMimeType = (value: string | undefined) => (value ?? '').split(';')[0].trim().toLowerCase()

export const isSupportedAudioType = (value: string | undefined) => baseMimeType(value) in AUDIO_EXTENSIONS

/** Model and trim names the transcriber might otherwise misspell. */
const TRANSCRIPTION_HINT =
  'Hyundai vehicles: IONIQ 5, IONIQ 5 N, IONIQ 6, IONIQ 9, KONA, KONA Electric, TUCSON, SANTA FE, SANTA CRUZ, PALISADE, ' +
  'ELANTRA, ELANTRA N, SONATA, VENUE. Terms: SUV, hybrid, plug-in hybrid, AWD, APR, MSRP, trims, Calligraphy, XRT.'

const HINT_VOCABULARY = ['ioniq', 'kona', 'tucson', 'santa fe', 'santa cruz', 'palisade', 'elantra', 'sonata', 'venue', 'calligraphy', 'xrt', 'msrp']
/** Phrases speech-to-text produces for silence or noise rather than anything said. */
const SILENCE_PHRASES = new Set(['you', 'thanks for watching', 'thank you for watching', 'please subscribe', 'subtitles by the amara org community', 'bye bye'])

/**
 * True when a transcript is not something the user said. For silent or noise-only audio the model
 * repeats the vocabulary hint ("Hyundai vehicles: IONIQ 5, KONA…") or a stock phrase; passing that on
 * would make the assistant act on a list of model names nobody asked for.
 */
export const isNonSpeechTranscript = (text: string) => {
  const normalized = text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!normalized) return true
  if (SILENCE_PHRASES.has(normalized)) return true
  if (/\b(hyundai vehicles|hyundai models|terms suv|context)\b/.test(normalized)) return true
  // Nobody names five or more models and terms in one breath; the hint does.
  return HINT_VOCABULARY.filter((word) => normalized.includes(word)).length >= 5
}

const readUpstreamError = async (response: Response, label: string) => {
  const body = await response.text().catch(() => '')
  return new VoiceUpstreamError(`${label} failed: ${response.status} ${body.slice(0, 200)}`)
}

/** fetch() to OpenAI; network/TLS failures become a 502 that names the likely cause. */
const callOpenAi = async (url: string, init: RequestInit, label: string) => {
  try {
    return await fetch(url, init)
  } catch (error) {
    const cause = (error as { cause?: { code?: string; message?: string } }).cause
    const detail = cause?.code ?? cause?.message ?? (error instanceof Error ? error.message : String(error))
    const hint = /CERT|SELF_SIGNED|UNABLE_TO/i.test(detail)
      ? ' (TLS certificate not trusted: start the server with --use-system-ca, as `npm run server` does)'
      : ''
    throw new VoiceUpstreamError(`${label} could not reach OpenAI: ${detail}${hint}`)
  }
}

export const transcribeAudio = async (audio: Buffer, mimeType: string) => {
  const settings = getVoiceSettings()
  const type = baseMimeType(mimeType)
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(audio)], { type }), `speech.${AUDIO_EXTENSIONS[type] ?? 'webm'}`)
  form.append('model', settings.sttModel)
  form.append('language', 'en')
  form.append('prompt', TRANSCRIPTION_HINT)
  form.append('response_format', 'json')

  const response = await callOpenAi(`${OPENAI_BASE_URL}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.apiKey}` },
    body: form,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }, 'Transcription')
  if (!response.ok) throw await readUpstreamError(response, 'Transcription')
  const payload = (await response.json()) as { text?: string }
  return (payload.text ?? '').trim()
}

export const synthesizeSpeech = async (text: string) => {
  const settings = getVoiceSettings()
  const response = await callOpenAi(`${OPENAI_BASE_URL}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: settings.ttsModel,
      voice: settings.ttsVoice,
      input: text,
      response_format: 'mp3',
      // Only gpt-4o-*-tts models take style instructions.
      ...(settings.ttsModel.startsWith('gpt-4o') ? { instructions: 'Warm, friendly and professional car-shopping assistant. Natural pace.' } : {}),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  }, 'Speech synthesis')
  if (!response.ok) throw await readUpstreamError(response, 'Speech synthesis')
  return Buffer.from(await response.arrayBuffer())
}

/**
 * Minimal per-client rate limit for the paid voice endpoints (fixed one-minute window).
 * In-memory is enough for a single API instance.
 */
export const createRateLimiter = (limitPerMinute: number, now: () => number = Date.now) => {
  const windows = new Map<string, { start: number; count: number }>()
  return (key: string) => {
    const time = now()
    const window = windows.get(key)
    if (!window || time - window.start >= 60_000) {
      if (windows.size > 5_000) windows.clear()
      windows.set(key, { start: time, count: 1 })
      return true
    }
    window.count += 1
    return window.count <= limitPerMinute
  }
}
