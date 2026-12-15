import { describe, expect, it } from 'vitest'
import { createSilenceDetector, voiceBands } from './useVoiceRecorder'

const run = (levels: Array<[number, number]>) => {
  const detect = createSilenceDetector()
  return levels.map(([level, at]) => detect(level, at))
}

describe('createSilenceDetector', () => {
  it('stops 2 seconds after the speaker goes quiet, not before', () => {
    expect(run([[0.1, 0], [0.1, 500], [0, 1000], [0, 2400], [0, 2500]])).toEqual(['continue', 'continue', 'continue', 'continue', 'stop'])
  })

  it('keeps listening through short pauses', () => {
    expect(run([[0.1, 0], [0, 1900], [0.1, 2000], [0, 3900]])).toEqual(['continue', 'continue', 'continue', 'continue'])
  })

  it('gives up when nobody speaks and caps a recording at 30 seconds', () => {
    expect(run([[0, 0], [0, 7900], [0, 8000]]).at(-1)).toBe('no_speech')
    const talking = Array.from({ length: 31 }, (_, second) => [0.1, second * 1000] as [number, number])
    expect(run(talking).at(-1)).toBe('stop')
  })

  it('treats a click or an echo blip as no speech instead of sending it', () => {
    const blip: Array<[number, number]> = [[0, 0], [0.1, 80], [0.1, 160], ...Array.from({ length: 100 }, (_, index) => [0, 240 + index * 80] as [number, number])]
    const decisions = run(blip)
    expect(decisions).not.toContain('stop')
    expect(decisions.at(-1)).toBe('no_speech')
  })
})

describe('voiceBands', () => {
  it('reports loudness per voice band for the waveform bars', () => {
    // 48 kHz, fftSize 1024 -> ~47 Hz per bin. Loud only around 300-450 Hz (band 2: 250-500 Hz).
    const spectrum = new Uint8Array(512)
    for (let bin = 7; bin <= 9; bin += 1) spectrum[bin] = 255
    const bands = voiceBands(spectrum, 48_000, 1024)

    expect(bands).toHaveLength(5)
    expect(bands[1]).toBeGreaterThan(0.5)
    expect(bands[0]).toBe(0)
    expect(bands[4]).toBe(0)
    expect(Math.max(...bands)).toBeLessThanOrEqual(1)
  })
})
