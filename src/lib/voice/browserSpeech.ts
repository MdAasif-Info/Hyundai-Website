/**
 * The browser's own speech features, used when the server has no voice configured.
 * Recognition exists in Chrome and Edge; synthesis in all current browsers.
 */

import { VOICE_NOT_UNDERSTOOD } from '../../../shared/voice'

type RecognitionResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> }
type RecognitionErrorEvent = { error: string }

type BrowserRecognition = {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  continuous: boolean
  onresult: ((event: RecognitionResultEvent) => void) | null
  onerror: ((event: RecognitionErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type RecognitionConstructor = new () => BrowserRecognition

const getRecognitionConstructor = (): RecognitionConstructor | null => {
  if (typeof window === 'undefined') return null
  const candidate = window as unknown as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }
  return candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition ?? null
}

export const isBrowserRecognitionSupported = () => getRecognitionConstructor() !== null

export const isBrowserSynthesisSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window

/** Listens for one utterance; the browser ends it on silence. Returns a function that stops listening. */
export const recognizeOnce = ({
  onTranscript,
  onError,
  onEnd,
}: {
  onTranscript: (text: string) => void
  onError: (message: string) => void
  onEnd: () => void
}) => {
  const Recognition = getRecognitionConstructor()
  if (!Recognition) {
    onError('Voice input is not supported in this browser.')
    onEnd()
    return () => undefined
  }

  const recognition = new Recognition()
  recognition.lang = 'en-US'
  recognition.interimResults = false
  recognition.maxAlternatives = 1
  recognition.continuous = false
  let heard = false
  recognition.onresult = (event) => {
    const text = Array.from(event.results)
      .map((result) => result[0]?.transcript ?? '')
      .join(' ')
      .trim()
    if (text) {
      heard = true
      onTranscript(text)
    }
  }
  recognition.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      onError('Microphone access is blocked. Allow the microphone for this site in your browser settings, then try again.')
    } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
      onError("Couldn't hear you clearly. Please try again.")
    }
  }
  recognition.onend = () => {
    if (!heard) onError(VOICE_NOT_UNDERSTOOD)
    onEnd()
  }
  recognition.start()
  return () => recognition.stop()
}

/** Speaks with the browser voice; resolves when finished or cancelled. */
export const speakWithBrowser = (text: string) =>
  new Promise<void>((resolve) => {
    if (!isBrowserSynthesisSupported()) {
      resolve()
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-US'
    utterance.rate = 1
    utterance.onend = () => resolve()
    utterance.onerror = () => resolve()
    window.speechSynthesis.speak(utterance)
  })

export const cancelBrowserSpeech = () => {
  if (isBrowserSynthesisSupported()) window.speechSynthesis.cancel()
}
