import express, { type NextFunction, type Request, type Response } from 'express'
import { VOICE_MAX_AUDIO_BYTES, VOICE_MAX_SPEECH_CHARS, VOICE_NOT_UNDERSTOOD, type VoiceTranscribeResponse } from '../../shared/voice.js'
import {
  baseMimeType,
  createRateLimiter,
  getVoiceConfig,
  getVoiceSettings,
  isNonSpeechTranscript,
  isSupportedAudioType,
  synthesizeSpeech,
  transcribeAudio,
} from './openaiVoice.js'

/**
 * Voice endpoints for the chat panel:
 * - GET  /api/voice/config      whether server speech is available (the client falls back to the browser otherwise)
 * - POST /api/voice/transcribe  raw audio body (Content-Type audio/*) -> { ok, text }
 * - POST /api/voice/speak       { text } -> audio/mpeg
 * Audio is forwarded to OpenAI and never stored; only the transcript becomes a chat message.
 */

const log = (entry: Record<string, unknown>) =>
  console.log(JSON.stringify({ timestamp: new Date().toISOString(), scope: 'api.voice', ...entry }))

const asyncRoute = (handler: (request: Request, response: Response) => Promise<void>) =>
  (request: Request, response: Response, next: NextFunction) => {
    void Promise.resolve(handler(request, response)).catch(next)
  }

export const createVoiceRouter = (limiter = createRateLimiter(30)) => {
  const router = express.Router()
  const clientKey = (request: Request) => request.ip ?? 'unknown'

  // Paid endpoints: refuse when voice is off, and cap requests per client.
  const guard = (request: Request, response: Response, next: NextFunction) => {
    if (!getVoiceSettings().enabled) {
      response.status(503).json({ ok: false, message: 'Voice is not configured on this server.' })
      return
    }
    if (!limiter(clientKey(request))) {
      response.status(429).json({ ok: false, message: 'Too many voice requests. Please wait a moment.' })
      return
    }
    next()
  }

  router.get('/config', (_request, response) => {
    response.set('Cache-Control', 'no-store')
    response.json(getVoiceConfig())
  })

  router.post(
    '/transcribe',
    guard,
    express.raw({ type: () => true, limit: VOICE_MAX_AUDIO_BYTES }),
    asyncRoute(async (request, response) => {
      const mimeType = request.get('content-type')
      const audio = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0)
      if (!isSupportedAudioType(mimeType)) {
        response.status(415).json({ ok: false, message: `Unsupported audio type: ${baseMimeType(mimeType) || 'none'}` } satisfies VoiceTranscribeResponse)
        return
      }
      // Under ~1 KB is a click or an empty recording, not speech.
      if (audio.length < 1024) {
        response.status(422).json({ ok: false, message: VOICE_NOT_UNDERSTOOD } satisfies VoiceTranscribeResponse)
        return
      }

      const startedAt = Date.now()
      const text = await transcribeAudio(audio, mimeType ?? '')
      const nonSpeech = isNonSpeechTranscript(text)
      log({ event: 'transcribe', bytes: audio.length, type: baseMimeType(mimeType), chars: text.length, non_speech: nonSpeech, ms: Date.now() - startedAt })
      if (nonSpeech) {
        response.status(422).json({ ok: false, message: VOICE_NOT_UNDERSTOOD } satisfies VoiceTranscribeResponse)
        return
      }
      response.json({ ok: true, text } satisfies VoiceTranscribeResponse)
    }),
  )

  router.post(
    '/speak',
    guard,
    asyncRoute(async (request, response) => {
      const text = typeof request.body?.text === 'string' ? request.body.text.trim() : ''
      if (!text) {
        response.status(400).json({ ok: false, message: 'text is required' })
        return
      }
      if (text.length > VOICE_MAX_SPEECH_CHARS) {
        response.status(413).json({ ok: false, message: `text must be at most ${VOICE_MAX_SPEECH_CHARS} characters` })
        return
      }

      const startedAt = Date.now()
      const audio = await synthesizeSpeech(text)
      log({ event: 'speak', chars: text.length, bytes: audio.length, ms: Date.now() - startedAt })
      response.set('Content-Type', 'audio/mpeg')
      response.set('Cache-Control', 'no-store')
      response.send(audio)
    }),
  )

  return router
}
