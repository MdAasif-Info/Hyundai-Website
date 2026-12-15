// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VOICE_NOT_UNDERSTOOD } from '../../shared/voice'

const recorder = vi.hoisted(() => ({
  callbacks: null as null | { onRecorded: (audio: Blob) => void; onError: (message: string) => void },
  start: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
}))

vi.mock('../lib/voice/useVoiceRecorder', () => ({
  useVoiceRecorder: (callbacks: typeof recorder.callbacks) => {
    recorder.callbacks = callbacks
    return { state: 'idle', start: recorder.start, stop: recorder.stop, cancel: recorder.cancel }
  },
}))

const { VoiceButton } = await import('./VoiceButton')

const renderButton = (mode: 'server' | 'browser' | 'unavailable') => {
  const props = {
    onStart: vi.fn(),
    onStatusChange: vi.fn(),
    onTranscript: vi.fn(),
    onError: vi.fn(),
  }
  render(<VoiceButton mode={mode} disabled={false} {...props} />)
  return props
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('VoiceButton', () => {
  it('records, transcribes on the server and hands back the text', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, text: 'show me hybrid SUVs' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const props = renderButton('server')

    fireEvent.click(screen.getByRole('button', { name: 'Start voice input' }))
    expect(props.onStart).toHaveBeenCalled()
    expect(recorder.start).toHaveBeenCalled()

    await act(async () => {
      recorder.callbacks?.onRecorded(new Blob([new Uint8Array(2048)], { type: 'audio/webm' }))
    })

    await waitFor(() => expect(props.onTranscript).toHaveBeenCalledWith('show me hybrid SUVs'))
    expect(fetchMock).toHaveBeenCalledWith('/api/voice/transcribe', expect.objectContaining({ method: 'POST' }))
    expect(props.onStatusChange).toHaveBeenCalledWith('transcribing')
    expect(props.onStatusChange).toHaveBeenLastCalledWith('idle')
  })

  it('reports "didn\'t catch that" instead of sending an empty message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, message: VOICE_NOT_UNDERSTOOD }), { status: 422 })))
    const props = renderButton('server')

    await act(async () => {
      recorder.callbacks?.onRecorded(new Blob([new Uint8Array(2048)], { type: 'audio/webm' }))
    })

    await waitFor(() => expect(props.onError).toHaveBeenCalledWith(VOICE_NOT_UNDERSTOOD))
    expect(props.onTranscript).not.toHaveBeenCalled()
  })

  it("falls back to the browser's speech recognition", () => {
    let instance: { onresult: (event: unknown) => void; onend: () => void } | null = null
    class FakeRecognition {
      lang = ''
      interimResults = true
      maxAlternatives = 0
      continuous = true
      onresult: ((event: unknown) => void) | null = null
      onerror = null
      onend: (() => void) | null = null
      start = vi.fn(() => {
        instance = this as unknown as typeof instance
      })
      stop = vi.fn()
      abort = vi.fn()
    }
    vi.stubGlobal('webkitSpeechRecognition', FakeRecognition)
    const props = renderButton('browser')

    fireEvent.click(screen.getByRole('button', { name: 'Start voice input' }))
    expect(screen.getByRole('button', { name: 'Stop recording and send' }).getAttribute('aria-pressed')).toBe('true')

    act(() => {
      instance?.onresult({ results: [[{ transcript: 'compare Kona and Venue' }]] })
      instance?.onend()
    })

    expect(props.onTranscript).toHaveBeenCalledWith('compare Kona and Venue')
    expect(screen.getByRole('button', { name: 'Start voice input' })).toBeTruthy()
  })

  it('is disabled with an explanation when no speech input is available', () => {
    renderButton('unavailable')
    expect((screen.getByRole('button', { name: 'Voice input is not supported in this browser' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
