import { useCallback, useEffect, useRef, useState } from 'react'
import { VOICE_MAX_RECORDING_SECONDS, VOICE_SILENCE_MS } from '../../../shared/voice'
import { loudness } from './levels'

export type SilenceDecision = 'continue' | 'stop' | 'no_speech'

type SilenceOptions = {
  /** Stop after this much quiet once speech has started. */
  silenceMs?: number
  /** Give up if nobody speaks within this time. */
  noSpeechMs?: number
  /** Hard cap on recording length. */
  maxMs?: number
  /** RMS level (0..1) above which the input counts as speech. */
  threshold?: number
  /** Total time above the threshold before the input counts as speech (ignores clicks and echo blips). */
  minSpeechMs?: number
}

/**
 * Decides when to end a recording from a stream of input levels:
 * 2 s of quiet after speech -> stop; no speech at all for 8 s -> no_speech; 30 s -> stop.
 */
export const createSilenceDetector = ({
  silenceMs = VOICE_SILENCE_MS,
  noSpeechMs = 8_000,
  maxMs = VOICE_MAX_RECORDING_SECONDS * 1000,
  threshold = 0.02,
  minSpeechMs = 300,
}: SilenceOptions = {}) => {
  let startedAt: number | null = null
  let previousAt: number | null = null
  let lastLoudAt = 0
  let voicedMs = 0

  return (level: number, now: number): SilenceDecision => {
    startedAt ??= now
    const elapsed = previousAt === null ? 0 : now - previousAt
    previousAt = now
    if (level >= threshold) {
      voicedMs += elapsed
      lastLoudAt = now
    }
    const hasSpoken = voicedMs >= minSpeechMs
    if (now - startedAt >= maxMs) return hasSpoken ? 'stop' : 'no_speech'
    if (!hasSpoken) return now - startedAt >= noSpeechMs ? 'no_speech' : 'continue'
    return now - lastLoudAt >= silenceMs ? 'stop' : 'continue'
  }
}

/** Speech frequency bands (Hz) for the 5 waveform bars. */
const VOICE_BANDS: Array<[number, number]> = [[90, 250], [250, 500], [500, 1000], [1000, 2000], [2000, 4000]]

/** Average loudness (0..1) of each voice band in an analyser byte spectrum. */
export const voiceBands = (spectrum: Uint8Array, sampleRate: number, fftSize: number) => {
  const hzPerBin = sampleRate / fftSize
  return VOICE_BANDS.map(([low, high]) => {
    const start = Math.max(0, Math.floor(low / hzPerBin))
    const end = Math.min(spectrum.length, Math.max(start + 1, Math.ceil(high / hzPerBin)))
    let total = 0
    for (let index = start; index < end; index += 1) total += spectrum[index]
    // Speech rarely fills the byte range; scale so normal talking reaches the top.
    return Math.min(1, total / (end - start) / 200)
  })
}

const PREFERRED_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']

const pickMimeType = () =>
  typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
    ? PREFERRED_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
    : ''

export const isRecordingSupported = () =>
  typeof navigator !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  typeof MediaRecorder !== 'undefined'

export const describeMicrophoneError = (error: unknown) => {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access is blocked. Allow the microphone for this site in your browser settings, then try again.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No microphone was found. Connect one and try again.'
  }
  return "Couldn't start the microphone. Please try again."
}

type RecorderCallbacks = {
  onRecorded: (audio: Blob) => void
  onNoSpeech: () => void
  onError: (message: string) => void
  /**
   * Overall input level and 5 voice-frequency bands (each 0..1), about 12 times a second,
   * for the live waveform. Not React state on purpose.
   */
  onLevel?: (level: number, bands: number[]) => void
}

export type RecorderState = 'idle' | 'starting' | 'recording'

/** Records one utterance from the microphone and ends it automatically on silence. */
export const useVoiceRecorder = ({ onRecorded, onNoSpeech, onError, onLevel }: RecorderCallbacks) => {
  const [state, setState] = useState<RecorderState>('idle')
  const callbacksRef = useRef({ onRecorded, onNoSpeech, onError, onLevel })
  const sessionRef = useRef<{
    recorder: MediaRecorder
    stream: MediaStream
    context: AudioContext
    timer: number
    outcome: 'recorded' | 'no_speech' | 'cancelled'
  } | null>(null)

  useEffect(() => {
    callbacksRef.current = { onRecorded, onNoSpeech, onError, onLevel }
  })

  const finish = useCallback((outcome: 'recorded' | 'no_speech' | 'cancelled') => {
    const session = sessionRef.current
    if (!session) return
    session.outcome = outcome
    window.clearInterval(session.timer)
    if (session.recorder.state !== 'inactive') {
      session.recorder.stop()
    }
  }, [])

  const start = useCallback(async () => {
    if (sessionRef.current || !isRecordingSupported()) return
    setState('starting')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (error) {
      setState('idle')
      callbacksRef.current.onError(describeMicrophoneError(error))
      return
    }

    const mimeType = pickMimeType()
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    const chunks: Blob[] = []
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    context.createMediaStreamSource(stream).connect(analyser)
    analyser.smoothingTimeConstant = 0.6
    const samples = new Float32Array(analyser.fftSize)
    const spectrum = new Uint8Array(analyser.frequencyBinCount)
    const detect = createSilenceDetector()

    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      analyser.getByteFrequencyData(spectrum)
      let sum = 0
      for (const sample of samples) sum += sample * sample
      const rms = Math.sqrt(sum / samples.length)
      callbacksRef.current.onLevel?.(loudness(rms), voiceBands(spectrum, context.sampleRate, analyser.fftSize))
      const decision = detect(rms, performance.now())
      if (decision === 'stop') finish('recorded')
      else if (decision === 'no_speech') finish('no_speech')
    }, 80)

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    recorder.onstop = () => {
      const session = sessionRef.current
      sessionRef.current = null
      stream.getTracks().forEach((track) => track.stop())
      void context.close().catch(() => undefined)
      callbacksRef.current.onLevel?.(0, [0, 0, 0, 0, 0])
      setState('idle')
      if (session?.outcome === 'recorded') {
        callbacksRef.current.onRecorded(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }))
      } else if (session?.outcome === 'no_speech') {
        callbacksRef.current.onNoSpeech()
      }
    }

    sessionRef.current = { recorder, stream, context, timer, outcome: 'recorded' }
    recorder.start(250)
    setState('recording')
  }, [finish])

  /** Stop and send what was recorded (second tap on the mic). */
  const stop = useCallback(() => finish('recorded'), [finish])
  /** Stop and throw the recording away. */
  const cancel = useCallback(() => finish('cancelled'), [finish])

  useEffect(() => () => finish('cancelled'), [finish])

  return { state, start, stop, cancel }
}
