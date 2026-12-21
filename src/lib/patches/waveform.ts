/**
 * The wave a patch makes, worked out from its settings, to draw beside its name as the scope on the
 * MD-7's screen does. It's a C4 held just after its attack, with the LFO, chorus and EQ left out: a
 * likeness to tell patches apart by, not AMY's output. Each wave is a loop, longer than is drawn at
 * once, so it can drift past without a seam.
 */
import type { Dx7Operator, Dx7Voice } from './dx7'
import { dx7Routing } from './dx7-algorithms'
import { JUNO_SLIDER_MAX, junoCutoffHz, junoResonanceQ } from './juno-view'
import type { JunoPatch } from './juno'

const NOTE_HZ = 261.63
/** How many turns of the note are drawn: the MD-7's scope shows about 21 ms, or five and a half. */
const TURNS = 5
const TURN_POINTS = 120
/** The samples drawn at once. */
export const WAVE_WINDOW = TURNS * TURN_POINTS
/** A whole number of turns even for a Juno's sub an octave under its lowest range. */
const LOOP_TURNS = 12
const LOOP = LOOP_TURNS * TURN_POINTS
/** What's worked out past the loop's end and faded into its start, for a wave that doesn't repeat. */
const FADE = 2 * TURN_POINTS
const POINTS = LOOP + FADE
/** Seconds from one sample to the next. */
const STEP = 1 / (NOTE_HZ * TURN_POINTS)
/** Above this the ear may hear a harmonic, but the drawing can't show it. */
const MAX_HZ = 12_000

/** Closed into a loop, and scaled to ±1 about its middle. A silent patch stays flat. */
function looped(raw: readonly number[]): number[] {
  const samples = Array.from({ length: LOOP }, (_, i) => {
    const start = Math.min(i / FADE, 1)
    return start < 1 ? raw[i] * start + raw[LOOP + i] * (1 - start) : raw[i]
  })
  const low = Math.min(...samples)
  const high = Math.max(...samples)
  const half = (high - low) / 2
  return samples.map((sample) => (half < 1e-6 ? 0 : (sample - low) / half - 1))
}

/** The same noise each time, so a drawing doesn't change by itself. */
const noiseAt = (index: number) => {
  const x = Math.sin(index * 127.1) * 43758.5453
  return 2 * (x - Math.floor(x)) - 1
}

/** The Juno's oscillators through its low-pass filter, as the sum of their harmonics. */
export function junoWaveform(patch: JunoPatch): number[] {
  const level = (value: number) => value / JUNO_SLIDER_MAX
  if (patch.vcaLevel === 0) return Array.from({ length: LOOP }, () => 0)
  const dcoHz = NOTE_HZ * (8 / patch.range)
  // The envelope is part of the way from its peak to its sustain.
  const opening =
    11 *
    level(patch.vcfEnv) *
    (patch.vcfEnvPolarity === 'negative' ? -1 : 1) *
    ((1 + level(patch.envSustain)) / 2)
  const cutoff = junoCutoffHz(patch.vcfFreq) * 2 ** opening
  const q = junoResonanceQ(patch.vcfRes)
  // Two 12 dB stages, or one.
  const stages = patch.lowPass12 ? 1 : 2
  const filtered = (hz: number) => {
    const r = hz / cutoff
    const real = 1 - r * r
    const imaginary = r / q
    return {
      gain: Math.hypot(real, imaginary) ** -stages,
      phase: -stages * Math.atan2(imaginary, real),
    }
  }
  const duty = 0.5 + (patch.pwmSource === 'manual' ? 0.5 * level(patch.dcoPwm) : 0)

  const partials: { hz: number; amp: number; phase: number }[] = []
  const add = (hz: number, amp: number, phase: number) => {
    if (Math.abs(amp) < 1e-4) return
    const { gain, phase: shift } = filtered(hz)
    partials.push({ hz, amp: amp * gain, phase: phase + shift })
  }
  for (let n = 1; n * dcoHz < MAX_HZ; n++) {
    if (patch.saw) add(n * dcoHz, 1 / (Math.PI * n), 0)
    if (patch.pulse) {
      add(
        n * dcoHz,
        (2 * Math.sin(Math.PI * n * duty)) / (Math.PI * n),
        Math.PI / 2 - Math.PI * n * duty,
      )
    }
  }
  // The sub is a square an octave down: odd harmonics only.
  for (let n = 1; (n * dcoHz) / 2 < MAX_HZ; n += 2) {
    add((n * dcoHz) / 2, (level(patch.dcoSub) * 2) / (Math.PI * n), 0)
  }

  const smoothing = 1 - Math.exp(-2 * Math.PI * cutoff * STEP)
  let noise = 0
  return looped(
    Array.from({ length: POINTS }, (_, i) => {
      const t = i * STEP
      noise += smoothing * (0.5 * level(patch.dcoNoise) * noiseAt(i) - noise)
      return partials.reduce(
        (sum, { hz, amp, phase }) => sum + amp * Math.sin(2 * Math.PI * hz * t + phase),
        noise,
      )
    }),
  )
}

const dx7Level = (level: number) => (level <= 0 ? 0 : 2 ** ((level - 99) / 8))

const operatorHz = ({ mode, coarse, fine, detune }: Dx7Operator) =>
  mode === 'fixed'
    ? 10 ** ((coarse & 3) + fine / 100)
    : NOTE_HZ * (coarse === 0 ? 0.5 : coarse) * (1 + (fine + (detune - 7) / 8) / 100)

/** The DX7's six operators modulating each other as the algorithm says. */
export function dx7Waveform(voice: Dx7Voice): number[] {
  const { carriers, modulators, feedback } = dx7Routing(voice.algorithm)
  const operators = voice.operators.map((operator) => ({
    hz: operatorHz(operator),
    // Between the envelope's peak and where it goes next: the peak alone has high operators that
    // soon die away, and the next level alone is silence for some. At 2, a modulator shifts another
    // by two whole turns.
    amp:
      2 *
      dx7Level(operator.outputLevel) *
      dx7Level(
        (Math.max(...operator.envelope.levels.slice(0, 3)) + operator.envelope.levels[1]) / 2,
      ),
  }))
  const feedbackAmount = voice.feedback === 0 ? 0 : 0.00125 * 2 ** voice.feedback
  const out = Array.from({ length: 6 }, () => 0)
  /** The feedback operator's last two samples. */
  let last = [0, 0]
  // Finer steps than are drawn, as the feedback is worked out from one step to the next.
  const STEPS = 4
  const samples: number[] = []
  for (let i = 0; i < POINTS * STEPS; i++) {
    const t = (i / STEPS) * STEP
    // Operators are only ever modulated by higher ones.
    for (let number = 6; number >= 1; number--) {
      const { hz, amp } = operators[number - 1]
      let turns = hz * t
      for (const modulator of modulators[number - 1]) turns += out[modulator - 1]
      if (number === feedback.to) turns += feedbackAmount * (last[0] + last[1])
      out[number - 1] = amp * Math.sin(2 * Math.PI * turns)
    }
    last = [out[feedback.from - 1], last[0]]
    if (i % STEPS === 0) samples.push(carriers.reduce((sum, carrier) => sum + out[carrier - 1], 0))
  }
  return looped(samples)
}

/** A plain sine, for a patch with no settings to work from. */
export const SINE_WAVE: readonly number[] = Array.from({ length: LOOP }, (_, i) =>
  Math.sin((2 * Math.PI * i) / TURN_POINTS),
)

/** How many samples the scope draws, and how far it looks for a place to start. */
const SCOPE_SAMPLES = 1024
const SCOPE_SEARCH = 800
/**
 * AMY leaves room for many notes at once, so one alone is drawn larger, and `tanh` rounds off what
 * would then go past the edges.
 */
export const SCOPE_GAIN = 10
/** What `scopeTrace` needs to read. */
export const SCOPE_INPUT = 2048

/**
 * What's being heard as `points` heights, drawn as the MD-7's scope draws it: the latest 21 ms or
 * so, from a rise through the middle if there is one, so a steady note holds still (ref 04 §8.5).
 */
export function scopeTrace(output: ArrayLike<number>, points: number): number[] {
  let start = 0
  for (let i = 1; i < SCOPE_SEARCH; i++) {
    if (output[i - 1] < 0 && output[i] >= 0) {
      start = i
      break
    }
  }
  return Array.from(
    { length: points },
    (_, i) => output[start + Math.floor((i * SCOPE_SAMPLES) / points)],
  )
}
