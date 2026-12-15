/** Voice settings the browser needs (no secrets). Returned by GET /api/voice/config. */
export type VoiceConfigResponse = {
  /** Server-side speech-to-text and text-to-speech are available. */
  enabled: boolean
  /** Longest recording the server accepts, in seconds. */
  maxRecordingSeconds: number
}

export type VoiceTranscribeResponse = { ok: true; text: string } | { ok: false; message: string }

/** Recording stops after this much silence once the user has started speaking. */
export const VOICE_SILENCE_MS = 2000
export const VOICE_MAX_RECORDING_SECONDS = 30
export const VOICE_MAX_AUDIO_BYTES = 5 * 1024 * 1024
export const VOICE_MAX_SPEECH_CHARS = 4000

/** Said (and shown) when a recording had no clear speech. */
export const VOICE_NOT_UNDERSTOOD = "I'm sorry, I didn't understand that. Could you repeat your question?"
