import { VOICE_NOT_UNDERSTOOD, type VoiceConfigResponse, type VoiceTranscribeResponse } from '../../../shared/voice'

const DISABLED: VoiceConfigResponse = { enabled: false, maxRecordingSeconds: 30 }

export class VoiceRequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'VoiceRequestError'
    this.status = status
  }
}

/** Server voice availability. Any failure means "use the browser's own speech, if any". */
export const fetchVoiceConfig = async (): Promise<VoiceConfigResponse> => {
  try {
    const response = await fetch('/api/voice/config', { headers: { Accept: 'application/json' } })
    if (!response.ok) return DISABLED
    const body = (await response.json()) as Partial<VoiceConfigResponse>
    return { enabled: body.enabled === true, maxRecordingSeconds: Number(body.maxRecordingSeconds) || 30 }
  } catch {
    return DISABLED
  }
}

const readMessage = async (response: Response, fallback: string) => {
  try {
    const body = (await response.json()) as { message?: string }
    return body.message || fallback
  } catch {
    return fallback
  }
}

export const transcribeRecording = async (audio: Blob, signal?: AbortSignal) => {
  const response = await fetch('/api/voice/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': audio.type || 'audio/webm' },
    body: audio,
    signal,
  })
  if (response.status === 422) {
    throw new VoiceRequestError(await readMessage(response, VOICE_NOT_UNDERSTOOD), 422)
  }
  if (!response.ok) {
    throw new VoiceRequestError("Sorry, I couldn't process that recording. Please try again or type your question.", response.status)
  }
  const body = (await response.json()) as VoiceTranscribeResponse
  if (!body.ok || !body.text.trim()) {
    throw new VoiceRequestError(VOICE_NOT_UNDERSTOOD, 422)
  }
  return body.text.trim()
}

export const fetchSpeechAudio = async (text: string, signal?: AbortSignal) => {
  const response = await fetch('/api/voice/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal,
  })
  if (!response.ok) {
    throw new VoiceRequestError(await readMessage(response, 'Speech is unavailable right now.'), response.status)
  }
  return response.blob()
}
