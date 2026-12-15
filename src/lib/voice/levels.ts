/**
 * Live audio levels (0..1) shared by the recorder, speech playback and the voice-mode
 * waveform. Plain mutable values read every animation frame, so audio never causes React renders.
 */
export const voiceLevels = {
  /** Microphone level while listening. */
  input: 0,
  /** Level of the reply being spoken (server audio only). */
  output: 0,
  /** True while `output` is measured from real audio; false for the browser voice. */
  outputMeasured: false,
}

/**
 * Maps RMS amplitude to a perceived loudness of 0..1 on a decibel scale (-50 dB → 0, -10 dB → 1),
 * so normal speech moves the waveform clearly while background hiss stays near zero.
 */
export const loudness = (rms: number) => {
  if (!(rms > 0)) return 0
  const decibels = 20 * Math.log10(rms)
  return Math.min(1, Math.max(0, (decibels + 50) / 40))
}
