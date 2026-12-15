import express from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ transcribeAudio: vi.fn(), synthesizeSpeech: vi.fn() }))

vi.mock('./openaiVoice.js', async () => {
  const actual = await vi.importActual<typeof import('./openaiVoice.js')>('./openaiVoice.js')
  return { ...actual, transcribeAudio: mocks.transcribeAudio, synthesizeSpeech: mocks.synthesizeSpeech }
})

const { createVoiceRouter } = await import('./routes.ts')
const { createRateLimiter } = await import('./openaiVoice.ts')

const withServer = async (limitPerMinute: number, run: (base: string) => Promise<void>) => {
  const app = express()
  app.use(express.json())
  app.use('/api/voice', createVoiceRouter(createRateLimiter(limitPerMinute)))
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const listening = app.listen(0, () => resolve(listening))
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('no address')
    await run(`http://127.0.0.1:${address.port}/api/voice`)
  } finally {
    server.close()
  }
}

const audio = (bytes = 4096) => new Uint8Array(bytes).fill(7)

describe('voice routes', () => {
  const originalKey = process.env.OPENAI_API_KEY
  const originalEnabled = process.env.VOICE_ENABLED

  beforeEach(() => {
    process.env.OPENAI_API_KEY = 'test-key'
    delete process.env.VOICE_ENABLED
  })

  afterEach(() => {
    process.env.OPENAI_API_KEY = originalKey
    if (originalEnabled === undefined) delete process.env.VOICE_ENABLED
    else process.env.VOICE_ENABLED = originalEnabled
    vi.clearAllMocks()
  })

  it('reports whether server voice is available', async () => {
    await withServer(30, async (base) => {
      expect(await (await fetch(`${base}/config`)).json()).toEqual({ enabled: true, maxRecordingSeconds: 30 })
      process.env.VOICE_ENABLED = 'false'
      expect(((await (await fetch(`${base}/config`)).json()) as { enabled: boolean }).enabled).toBe(false)
    })
  })

  it('transcribes a supported recording and rejects bad input without calling OpenAI', async () => {
    mocks.transcribeAudio.mockResolvedValue('show me SUVs under 40k')
    await withServer(30, async (base) => {
      const ok = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/webm;codecs=opus' }, body: audio() })
      expect(await ok.json()).toEqual({ ok: true, text: 'show me SUVs under 40k' })
      expect(mocks.transcribeAudio).toHaveBeenCalledWith(expect.any(Buffer), 'audio/webm;codecs=opus')

      const wrongType = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'hello' })
      expect(wrongType.status).toBe(415)
      const tooShort = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: audio(200) })
      expect(tooShort.status).toBe(422)
      const tooLarge = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: audio(6 * 1024 * 1024) })
      expect(tooLarge.status).toBe(413)
      expect(mocks.transcribeAudio).toHaveBeenCalledTimes(1)
    })
  })

  it('answers 422 when nothing was heard', async () => {
    mocks.transcribeAudio.mockResolvedValue('')
    await withServer(30, async (base) => {
      const response = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/mp4' }, body: audio() })
      expect(response.status).toBe(422)
      expect(((await response.json()) as { ok: boolean }).ok).toBe(false)
    })
  })

  it('answers 422 when silence comes back as the echoed vocabulary hint', async () => {
    mocks.transcribeAudio.mockResolvedValue('Hyundai vehicles: IONIQ 5, KONA, TUCSON, SANTA FE, PALISADE, ELANTRA, SONATA, VENUE.')
    await withServer(30, async (base) => {
      const response = await fetch(`${base}/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/mp4' }, body: audio() })
      expect(response.status).toBe(422)
    })
  })

  it('returns MP3 speech and validates the text', async () => {
    mocks.synthesizeSpeech.mockResolvedValue(Buffer.from('ID3-fake-mp3'))
    await withServer(30, async (base) => {
      const speak = (text: unknown) =>
        fetch(`${base}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })

      const ok = await speak('Showing Hyundai SUVs.')
      expect(ok.headers.get('content-type')).toBe('audio/mpeg')
      expect(Buffer.from(await ok.arrayBuffer()).toString()).toBe('ID3-fake-mp3')
      expect((await speak('   ')).status).toBe(400)
      expect((await speak('a'.repeat(4001))).status).toBe(413)
      expect(mocks.synthesizeSpeech).toHaveBeenCalledTimes(1)
    })
  })

  it('refuses when voice is disabled and rate-limits each client', async () => {
    await withServer(2, async (base) => {
      process.env.VOICE_ENABLED = 'false'
      expect((await fetch(`${base}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hi"}' })).status).toBe(503)

      delete process.env.VOICE_ENABLED
      mocks.synthesizeSpeech.mockResolvedValue(Buffer.from('mp3'))
      const statuses: number[] = []
      for (let i = 0; i < 3; i += 1) {
        statuses.push((await fetch(`${base}/speak`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"text":"hi"}' })).status)
      }
      expect(statuses).toEqual([200, 200, 429])
    })
  })
})

describe('isNonSpeechTranscript', () => {
  it('flags hint echoes and stock silence phrases but keeps real requests', async () => {
    const { isNonSpeechTranscript } = await vi.importActual<typeof import('./openaiVoice.js')>('./openaiVoice.js')
    expect(isNonSpeechTranscript('Hyundai models: Venue, Kona, Tucson, Santa Fe, Palisade, Elantra, Sonata.')).toBe(true)
    expect(isNonSpeechTranscript('context: ###\nHyundai modèles : Venue, Kona\n###')).toBe(true)
    expect(isNonSpeechTranscript('Thanks for watching!')).toBe(true)
    expect(isNonSpeechTranscript('  ...  ')).toBe(true)
    expect(isNonSpeechTranscript('Compare Kona and Venue.')).toBe(false)
    expect(isNonSpeechTranscript('Thank you')).toBe(false)
    expect(isNonSpeechTranscript('Which is bigger, the Tucson, Santa Fe or Palisade?')).toBe(false)
  })
})

describe('OpenAI voice client', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends transcription and speech requests with the right model, file name and voice', async () => {
    process.env.OPENAI_API_KEY = 'test-key'
    const actual = await vi.importActual<typeof import('./openaiVoice.js')>('./openaiVoice.js')
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/audio/transcriptions')) {
        const form = init.body as FormData
        expect(form.get('model')).toBe('gpt-4o-mini-transcribe')
        expect((form.get('file') as File).name).toBe('speech.webm')
        return new Response(JSON.stringify({ text: ' compare Tucson and Santa Fe ' }), { status: 200 })
      }
      const body = JSON.parse(String(init.body))
      expect(body).toMatchObject({ model: 'gpt-4o-mini-tts', voice: 'alloy', input: 'Hello', response_format: 'mp3' })
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)

    expect(await actual.transcribeAudio(Buffer.from(audio()), 'audio/webm;codecs=opus')).toBe('compare Tucson and Santa Fe')
    expect([...(await actual.synthesizeSpeech('Hello'))]).toEqual([1, 2, 3])
    expect(fetchMock.mock.calls.every(([, init]) => (init.headers as Record<string, string>).Authorization === 'Bearer test-key')).toBe(true)
  })

  it('turns upstream failures into a 502 error', async () => {
    const actual = await vi.importActual<typeof import('./openaiVoice.js')>('./openaiVoice.js')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad key', { status: 401 })))
    await expect(actual.synthesizeSpeech('Hello')).rejects.toMatchObject({ name: 'VoiceUpstreamError', status: 502 })
  })

  it('explains certificate failures when OpenAI cannot be reached', async () => {
    const actual = await vi.importActual<typeof import('./openaiVoice.js')>('./openaiVoice.js')
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' } })
    }))
    await expect(actual.transcribeAudio(Buffer.from(audio()), 'audio/webm')).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining('--use-system-ca'),
    })
  })
})
