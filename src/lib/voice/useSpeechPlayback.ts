import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelBrowserSpeech, isBrowserSynthesisSupported, speakWithBrowser } from './browserSpeech'
import { loudness, voiceLevels } from './levels'
import { fetchSpeechAudio } from './voiceApi'

export type PlaybackState = { key: string; phase: 'loading' | 'playing' } | null

type PlaybackOptions = {
  serverVoice: boolean
  /** Called when a reply finishes playing on its own (not when stopped). */
  onFinished?: (key: string) => void
}

let sharedContext: AudioContext | null = null

/**
 * Routes an <audio> element through an analyser so the waveform can follow the reply.
 * Skipped (audio plays normally) if Web Audio is unavailable or the context cannot run.
 */
const measureOutput = async (audio: HTMLAudioElement) => {
  if (typeof AudioContext === 'undefined') return () => undefined
  try {
    sharedContext ??= new AudioContext()
    if (sharedContext.state !== 'running') await sharedContext.resume()
    if (sharedContext.state !== 'running') return () => undefined
    const source = sharedContext.createMediaElementSource(audio)
    const analyser = sharedContext.createAnalyser()
    analyser.fftSize = 512
    source.connect(analyser)
    analyser.connect(sharedContext.destination)
    const samples = new Float32Array(analyser.fftSize)
    let frame = 0
    const tick = () => {
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += sample * sample
      voiceLevels.output = loudness(Math.sqrt(sum / samples.length))
      frame = window.requestAnimationFrame(tick)
    }
    voiceLevels.outputMeasured = true
    tick()
    return () => {
      window.cancelAnimationFrame(frame)
      voiceLevels.output = 0
      voiceLevels.outputMeasured = false
      source.disconnect()
      analyser.disconnect()
    }
  } catch {
    return () => undefined
  }
}

/**
 * Plays assistant replies aloud: server (OpenAI) speech when available, otherwise the
 * browser voice. Only one reply plays at a time; starting a new one or calling stop()
 * cancels the current one, including a request still in flight.
 */
export const useSpeechPlayback = ({ serverVoice, onFinished }: PlaybackOptions) => {
  const [playback, setPlayback] = useState<PlaybackState>(null)
  const onFinishedRef = useRef(onFinished)
  const currentRef = useRef<{
    abort: AbortController
    audio: HTMLAudioElement | null
    url: string | null
    unmeasure: () => void
  } | null>(null)

  useEffect(() => {
    onFinishedRef.current = onFinished
  })

  const release = useCallback(() => {
    const current = currentRef.current
    currentRef.current = null
    if (!current) return
    current.abort.abort()
    current.unmeasure()
    if (current.audio) {
      current.audio.onended = null
      current.audio.onerror = null
      current.audio.pause()
    }
    if (current.url) URL.revokeObjectURL(current.url)
  }, [])

  const stop = useCallback(() => {
    release()
    cancelBrowserSpeech()
    setPlayback(null)
  }, [release])

  const speak = useCallback(
    async (text: string, key: string) => {
      stop()
      const spoken = text.trim()
      if (!spoken) return

      const abort = new AbortController()
      const session: { abort: AbortController; audio: HTMLAudioElement | null; url: string | null; unmeasure: () => void } = {
        abort,
        audio: null,
        url: null,
        unmeasure: () => undefined,
      }
      currentRef.current = session
      const isCurrent = () => currentRef.current === session
      const done = (finishedNaturally: boolean) => {
        if (!isCurrent()) return
        release()
        setPlayback(null)
        if (finishedNaturally) onFinishedRef.current?.(key)
      }

      const playInBrowser = async () => {
        if (!isBrowserSynthesisSupported() || !isCurrent()) {
          done(false)
          return
        }
        setPlayback({ key, phase: 'playing' })
        await speakWithBrowser(spoken)
        done(true)
      }

      if (!serverVoice) {
        await playInBrowser()
        return
      }

      setPlayback({ key, phase: 'loading' })
      try {
        const blob = await fetchSpeechAudio(spoken, abort.signal)
        if (!isCurrent()) return
        session.url = URL.createObjectURL(blob)
        const audio = new Audio(session.url)
        session.audio = audio
        audio.onended = () => done(true)
        audio.onerror = () => done(false)
        session.unmeasure = await measureOutput(audio)
        if (!isCurrent()) return
        await audio.play()
        if (isCurrent()) setPlayback({ key, phase: 'playing' })
      } catch (error) {
        if (!isCurrent() || (error instanceof DOMException && error.name === 'AbortError')) return
        // Server speech failed or autoplay was blocked: use the browser voice instead.
        release()
        currentRef.current = session
        session.audio = null
        session.url = null
        session.unmeasure = () => undefined
        await playInBrowser()
      }
    },
    [release, serverVoice, stop],
  )

  useEffect(() => () => stop(), [stop])

  return { playback, speak, stop }
}
