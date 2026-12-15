import { memo, useEffect, useRef } from 'react'
import { voiceLevels } from '../lib/voice/levels'

export type VoiceWaveMode = 'idle' | 'listening' | 'thinking' | 'speaking'

type VoiceWaveProps = Readonly<{
  mode: VoiceWaveMode
  className?: string
  /** Thinner, calmer lines for the compact bar under the stage. */
  compact?: boolean
}>

/**
 * Line colours and motion, in the style of the hyundaiusa.com voice assistant: long, gently crossing
 * waves that each keep their own height and drift, so they stay distinct even when nobody is talking.
 */
const LINES = [
  { color: 'rgba(255, 255, 255, 0.95)', width: 1.6, frequency: 1.15, speed: 0.55, amplitude: 1, phase: 0, breath: 0.37, dash: [2, 4] },
  { color: 'rgba(127, 214, 255, 0.95)', width: 1.5, frequency: 0.85, speed: -0.42, amplitude: 0.85, phase: 1.9, breath: 0.29 },
  { color: 'rgba(57, 166, 255, 0.9)', width: 1.5, frequency: 1.45, speed: 0.7, amplitude: 0.7, phase: 3.1, breath: 0.45 },
  { color: 'rgba(29, 116, 255, 0.85)', width: 1.3, frequency: 0.65, speed: -0.33, amplitude: 0.9, phase: 4.4, breath: 0.23 },
  { color: 'rgba(255, 255, 255, 0.6)', width: 1.1, frequency: 1.75, speed: 0.48, amplitude: 0.55, phase: 5.6, breath: 0.51 },
]

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Target loudness for the current mode; speech without a measured level gets a natural-looking pulse. */
const targetLevel = (mode: VoiceWaveMode, time: number) => {
  switch (mode) {
    case 'listening':
      return voiceLevels.input
    case 'speaking':
      return voiceLevels.outputMeasured
        ? voiceLevels.output
        : 0.35 + 0.2 * Math.sin(time * 7) * Math.sin(time * 2.3) + 0.1 * Math.sin(time * 13)
    case 'thinking':
      return 0.1 + 0.05 * Math.sin(time * 3)
    default:
      return 0.03
  }
}

/** Flowing sine lines whose height follows the voice: the user's while listening, the reply's while speaking. */
function VoiceWaveComponent({ mode, className, compact = false }: VoiceWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const modeRef = useRef(mode)

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return undefined

    let frame = 0
    let level = 0
    const still = prefersReducedMotion()
    const lines = compact ? LINES.slice(0, 3) : LINES

    const draw = (now: number) => {
      const time = now / 1000
      const ratio = window.devicePixelRatio || 1
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio)
        canvas.height = Math.round(height * ratio)
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)

      level += (Math.min(1, Math.max(0, targetLevel(modeRef.current, time))) - level) * 0.2
      const maxAmplitude = height * 0.45
      // Lines keep a visible resting height and grow with the voice.
      const resting = compact ? 0.22 : 0.3
      const amplitude = maxAmplitude * (resting + level * (1 - resting))
      const middle = height / 2
      const steps = Math.max(48, Math.round(width / 4))
      const motion = still ? 0 : 1

      for (const line of lines) {
        context.beginPath()
        context.strokeStyle = line.color
        context.lineWidth = line.width * (compact ? 0.85 : 1)
        context.setLineDash(line.dash && !compact ? line.dash : [])
        // Each line swells and settles on its own rhythm so they cross instead of stacking.
        const breathing = 0.65 + 0.35 * Math.sin(time * line.breath * 2 * motion + line.phase)
        const lineAmplitude = amplitude * line.amplitude * breathing
        for (let index = 0; index <= steps; index += 1) {
          const x = index / steps
          // Taper towards the edges so the lines meet in a calm horizon.
          const envelope = 0.35 + 0.65 * Math.sin(Math.PI * x)
          const y =
            middle +
            Math.sin(x * Math.PI * 2 * line.frequency + time * line.speed * motion + line.phase) * lineAmplitude * envelope
          if (index === 0) context.moveTo(0, y)
          else context.lineTo(x * width, y)
        }
        context.stroke()
      }
      if (!still) frame = window.requestAnimationFrame(draw)
    }

    frame = window.requestAnimationFrame(draw)
    return () => window.cancelAnimationFrame(frame)
  }, [compact])

  return <canvas ref={canvasRef} className={['voice-wave-canvas', className].filter(Boolean).join(' ')} aria-hidden="true" />
}

export const VoiceWave = memo(VoiceWaveComponent)
