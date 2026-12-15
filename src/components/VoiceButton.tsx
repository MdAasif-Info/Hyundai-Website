import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react'
import { LoaderCircle, Mic } from 'lucide-react'
import { VOICE_NOT_UNDERSTOOD } from '../../shared/voice'
import { recognizeOnce } from '../lib/voice/browserSpeech'
import { voiceLevels } from '../lib/voice/levels'
import { useVoiceRecorder } from '../lib/voice/useVoiceRecorder'
import { transcribeRecording, VoiceRequestError } from '../lib/voice/voiceApi'

export type VoiceInputMode = 'server' | 'browser' | 'unavailable'
export type VoiceInputStatus = 'idle' | 'listening' | 'transcribing'

export type VoiceButtonHandle = {
  /** Starts listening if idle (voice mode uses this to continue the conversation). */
  startListening: () => void
}

type VoiceButtonProps = Readonly<{
  mode: VoiceInputMode
  disabled: boolean
  /** Called when listening starts, e.g. to stop a reply that is being read aloud. */
  onStart: () => void
  onStatusChange: (status: VoiceInputStatus) => void
  onTranscript: (text: string) => void
  onError: (message: string) => void
  /** Show the small waveform inside the button while listening (off in voice mode, which has its own). */
  showInlineWave?: boolean
  ref?: Ref<VoiceButtonHandle>
}>

/**
 * Composer mic: tap to talk, tap again (or pause for 2 s) to send, Esc to cancel.
 * Uses server speech-to-text when available, otherwise the browser's recognition.
 */
export function VoiceButton({ mode, disabled, onStart, onStatusChange, onTranscript, onError, showInlineWave = true, ref }: VoiceButtonProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const stopBrowserRef = useRef<(() => void) | null>(null)
  const transcribeAbortRef = useRef<AbortController | null>(null)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [isBrowserListening, setIsBrowserListening] = useState(false)

  const handleRecorded = useCallback(
    async (audio: Blob) => {
      const abort = new AbortController()
      transcribeAbortRef.current = abort
      setIsTranscribing(true)
      try {
        onTranscript(await transcribeRecording(audio, abort.signal))
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          onError(error instanceof VoiceRequestError ? error.message : "Sorry, I couldn't process that recording. Please try again.")
        }
      } finally {
        transcribeAbortRef.current = null
        setIsTranscribing(false)
      }
    },
    [onError, onTranscript],
  )

  const recorder = useVoiceRecorder({
    onRecorded: (audio) => void handleRecorded(audio),
    onNoSpeech: () => onError(VOICE_NOT_UNDERSTOOD),
    onError,
    // Drives the waveform bars via CSS variables, without re-rendering React.
    onLevel: (level, bands) => {
      const button = buttonRef.current
      if (!button) return
      voiceLevels.input = level
      button.style.setProperty('--voice-level', level.toFixed(2))
      bands.forEach((band, index) => button.style.setProperty(`--voice-band-${index}`, band.toFixed(2)))
    },
  })

  const isListening = recorder.state !== 'idle' || isBrowserListening
  const status: VoiceInputStatus = isTranscribing ? 'transcribing' : isListening ? 'listening' : 'idle'

  useEffect(() => {
    onStatusChange(status)
  }, [onStatusChange, status])

  useEffect(
    () => () => {
      stopBrowserRef.current?.()
      transcribeAbortRef.current?.abort()
    },
    [],
  )

  const stopListening = () => {
    if (mode === 'server') recorder.stop()
    else stopBrowserRef.current?.()
  }

  const beginListening = () => {
    onStart()
    if (mode === 'server') {
      void recorder.start()
      return
    }
    setIsBrowserListening(true)
    stopBrowserRef.current = recognizeOnce({
      onTranscript,
      onError,
      onEnd: () => {
        stopBrowserRef.current = null
        setIsBrowserListening(false)
      },
    })
  }

  const handleClick = () => {
    if (isTranscribing) return
    if (isListening) {
      stopListening()
      return
    }
    beginListening()
  }

  useImperativeHandle(ref, () => ({
    startListening: () => {
      if (mode !== 'unavailable' && !isListening && !isTranscribing) beginListening()
    },
  }))

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' && isListening) {
      event.preventDefault()
      if (mode === 'server') recorder.cancel()
      else stopBrowserRef.current?.()
    }
  }

  const label =
    mode === 'unavailable'
      ? 'Voice input is not supported in this browser'
      : status === 'listening'
        ? 'Stop recording and send'
        : status === 'transcribing'
          ? 'Transcribing your message'
          : 'Start voice input'

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`composer-mic voice-button voice-button--${status}`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      disabled={mode === 'unavailable' || isTranscribing || (disabled && !isListening)}
      aria-label={label}
      aria-pressed={status === 'listening'}
      title={label}
    >
      {status === 'transcribing' ? (
        <LoaderCircle className="voice-button__spinner" size={16} strokeWidth={2.2} aria-hidden="true" />
      ) : status === 'listening' && showInlineWave ? (
        // Bars follow the live voice bands (low pitch in the middle, highs at the edges).
        <span className={`voice-wave ${mode === 'browser' ? 'voice-wave--idle-motion' : ''}`} aria-hidden="true">
          {[3, 1, 0, 2, 4].map((band) => (
            <span key={band} className="voice-wave__bar" style={{ '--bar-band': `var(--voice-band-${band}, 0)` } as CSSProperties} />
          ))}
        </span>
      ) : (
        <Mic size={16} strokeWidth={2} aria-hidden="true" />
      )}
    </button>
  )
}
