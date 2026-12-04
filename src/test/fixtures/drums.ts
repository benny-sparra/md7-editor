/**
 * Drum sounds synthesised in code for the demo card, so its samples sound like their names
 * without putting binary files in the repo. The voices follow the analogue circuits of a classic
 * drum machine: swept sines for kick and toms, filtered noise for snare, clap and shaker, and a
 * bank of detuned square waves for hats and cowbell.
 *
 * Noise comes from a seeded generator, so every build makes byte-identical files.
 *
 * Imports are relative, not `@/`, because Playwright also loads this file.
 */

export type DrumVoice =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'closedHat'
  | 'openHat'
  | 'congaHigh'
  | 'congaLow'
  | 'shaker'
  | 'cowbell'

/** Length of each voice in seconds. */
export const DRUM_SECONDS: Record<DrumVoice, number> = {
  kick: 0.6,
  snare: 0.3,
  clap: 0.35,
  closedHat: 0.12,
  openHat: 0.5,
  congaHigh: 0.25,
  congaLow: 0.3,
  shaker: 0.15,
  cowbell: 0.25,
}

/** Mulberry32: a small seeded PRNG giving white noise in [-1, 1). */
function noise(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * 2 - 1
  }
}

type FilterKind = 'highpass' | 'bandpass' | 'lowpass'

/** An RBJ cookbook biquad, returned as a per-sample function. */
function biquad(kind: FilterKind, frequency: number, q: number, rate: number) {
  const w = (2 * Math.PI * frequency) / rate
  const alpha = Math.sin(w) / (2 * q)
  const cos = Math.cos(w)
  const [b0, b1, b2] =
    kind === 'lowpass'
      ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
      : kind === 'highpass'
        ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        : [alpha, 0, -alpha]
  const a0 = 1 + alpha
  const a1 = -2 * cos
  const a2 = 1 - alpha
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  return (x: number) => {
    const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}

const decay = (t: number, tau: number) => Math.exp(-t / tau)
const square = (phase: number) => (phase % 1 < 0.5 ? 1 : -1)

/** Scales `samples` so the loudest one peaks at `peak` (about -1 dBFS by default). */
function normalise(samples: Float32Array, peak = 0.89): Float32Array {
  let max = 0
  for (const value of samples) max = Math.max(max, Math.abs(value))
  if (max > 0) for (let i = 0; i < samples.length; i++) samples[i] *= peak / max
  return samples
}

/** A short fade at the end so no voice stops with a click. */
function fadeOut(samples: Float32Array, rate: number, seconds = 0.005) {
  const frames = Math.min(samples.length, Math.round(seconds * rate))
  for (let i = 0; i < frames; i++) samples[samples.length - 1 - i] *= i / frames
  return samples
}

/** A pitched drum: a sine whose pitch falls from `from` to `to`, plus a noise click. */
function tonal(rate: number, frames: number, from: number, to: number, sweep: number, tau: number) {
  const out = new Float32Array(frames)
  const random = noise(from)
  const click = biquad('bandpass', from * 6, 1, rate)
  let phase = 0
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    phase += (to + (from - to) * decay(t, sweep)) / rate
    out[i] = Math.sin(2 * Math.PI * phase) * decay(t, tau) + click(random()) * decay(t, 0.004) * 0.6
  }
  return out
}

/** The six detuned squares of an analogue hi-hat, high-passed to a metallic hiss. */
function metal(rate: number, frames: number, tau: number, seed: number) {
  const partials = [205.3, 304.4, 369.6, 522.7, 540, 800]
  const band = biquad('bandpass', 10_000, 1.2, rate)
  const high = biquad('highpass', 7000, 0.7, rate)
  const random = noise(seed)
  const out = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    let sum = 0
    for (const hz of partials) sum += square(hz * t)
    out[i] = high(band(sum / 6 + random() * 0.15)) * decay(t, tau)
  }
  return out
}

function kick(rate: number, frames: number) {
  const out = tonal(rate, frames, 160, 48, 0.035, 0.16)
  const soft = biquad('lowpass', 2000, 0.7, rate)
  // Soft saturation thickens it the way an overdriven channel would.
  for (let i = 0; i < frames; i++) out[i] = Math.tanh(soft(out[i]) * 1.6)
  return out
}

function snare(rate: number, frames: number) {
  const random = noise(2)
  const high = biquad('highpass', 1800, 0.7, rate)
  const out = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    const body =
      (Math.sin(2 * Math.PI * 185 * t) * 0.7 + Math.sin(2 * Math.PI * 330 * t) * 0.4) *
      decay(t, 0.05)
    out[i] = body + high(random()) * decay(t, 0.075) * 1.1
  }
  return out
}

function clap(rate: number, frames: number) {
  const random = noise(3)
  const band = biquad('bandpass', 1200, 1.4, rate)
  const out = new Float32Array(frames)
  const bursts = [0, 0.011, 0.022, 0.031]
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    let envelope = 0
    for (const start of bursts)
      if (t >= start) envelope = Math.max(envelope, decay(t - start, 0.004))
    if (t >= bursts.at(-1)!) envelope = Math.max(envelope, decay(t - bursts.at(-1)!, 0.07) * 0.8)
    out[i] = band(random()) * envelope
  }
  return out
}

function shaker(rate: number, frames: number) {
  const random = noise(8)
  const band = biquad('bandpass', 6500, 1.5, rate)
  const out = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    const envelope = Math.min(1, t / 0.018) * decay(Math.max(0, t - 0.018), 0.035)
    out[i] = band(random()) * envelope
  }
  return out
}

function cowbell(rate: number, frames: number) {
  const band = biquad('bandpass', 2640, 1.2, rate)
  const out = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    const t = i / rate
    const envelope = decay(t, 0.015) * 0.6 + decay(t, 0.12) * 0.4
    out[i] = band((square(540 * t) + square(800 * t)) / 2) * envelope
  }
  return out
}

/** Renders one voice as mono samples at `rate`, normalised and faded out. */
export function drum(voice: DrumVoice, rate = 48_000): Float32Array {
  const frames = Math.round(DRUM_SECONDS[voice] * rate)
  const render: Record<DrumVoice, () => Float32Array> = {
    kick: () => kick(rate, frames),
    snare: () => snare(rate, frames),
    clap: () => clap(rate, frames),
    closedHat: () => metal(rate, frames, 0.018, 4),
    openHat: () => metal(rate, frames, 0.16, 5),
    congaHigh: () => tonal(rate, frames, 420, 370, 0.012, 0.07),
    congaLow: () => tonal(rate, frames, 290, 250, 0.015, 0.09),
    shaker: () => shaker(rate, frames),
    cowbell: () => cowbell(rate, frames),
  }
  return fadeOut(normalise(render[voice]()), rate)
}

// One row per voice, two bars of sixteenths: digits are levels out of 9, dots are rests.
const BREAKBEAT: [DrumVoice, number, string][] = [
  ['kick', 0, '9.....7..6......9.....7...8.....'],
  ['snare', 0.1, '....9..3.3..9..4....9..3.3..9.5.'],
  ['closedHat', 0.35, '6.4.6.4.6.4.6...6.4.6.4.6.4.6...'],
  ['openHat', 0.35, '..............5...............5.'],
  ['shaker', -0.4, '.3.3.3.3.3.3.3.3.3.3.3.3.3.3.3.3'],
]

const swungStep = (index: number, bpm: number, rate: number) => {
  const step = 60 / bpm / 4
  return Math.round((index * step + (index % 2 === 1 ? step * 0.12 : 0)) * rate)
}

/**
 * Where `breakbeat` starts each hit of `voices`, in frames, sorted and without repeats: the
 * answers onset detection is tested against.
 */
export function breakbeatHits(voices: readonly DrumVoice[], bpm = 96, rate = 44_100): number[] {
  const frames = new Set<number>()
  for (const [name, , row] of BREAKBEAT) {
    if (!voices.includes(name)) continue
    for (let index = 0; index < row.length; index++) {
      if (row[index] !== '.') frames.add(swungStep(index, bpm, rate))
    }
  }
  return [...frames].sort((a, b) => a - b)
}

/** A hit for `drumHits`: a voice at a time in seconds, with a level (1 = the voice's peak). */
export interface DrumHit {
  voice: DrumVoice
  at: number
  level?: number
}

/**
 * Mono audio `seconds` long with `hits` placed at known frames, for testing onset detection.
 * `noise` adds a seeded noise floor at that peak level; `tone` adds a held sine under everything.
 */
export function drumHits(
  hits: readonly DrumHit[],
  seconds: number,
  rate = 48_000,
  options: { noise?: number; tone?: { hz: number; level: number } } = {},
): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate))
  for (const hit of hits) {
    const sound = drum(hit.voice, rate)
    const start = Math.round(hit.at * rate)
    const level = hit.level ?? 1
    for (let i = 0; i < sound.length && start + i < out.length; i++) {
      out[start + i] += sound[i] * level * 0.5
    }
  }
  const random = noise(99)
  for (let i = 0; i < out.length; i++) {
    if (options.noise) out[i] += random() * options.noise
    if (options.tone)
      out[i] += Math.sin((2 * Math.PI * options.tone.hz * i) / rate) * options.tone.level
  }
  return out
}

/**
 * A two-bar stereo breakbeat at `bpm`, built from the voices above. Steps are sixteenths with a
 * little swing; each hit carries a level and a pan from -1 (left) to 1 (right).
 */
export function breakbeat(bpm = 96, rate = 44_100): [left: Float32Array, right: Float32Array] {
  const step = 60 / bpm / 4
  const frames = Math.round(step * 32 * rate)
  const left = new Float32Array(frames)
  const right = new Float32Array(frames)
  const voices = new Map<DrumVoice, Float32Array>()
  const voiceOf = (name: DrumVoice) => {
    if (!voices.has(name)) voices.set(name, drum(name, rate))
    return voices.get(name)!
  }

  for (const [name, pan, row] of BREAKBEAT) {
    const sound = voiceOf(name)
    const gainLeft = Math.cos(((pan + 1) * Math.PI) / 4)
    const gainRight = Math.sin(((pan + 1) * Math.PI) / 4)
    for (let index = 0; index < row.length; index++) {
      if (row[index] === '.') continue
      const start = swungStep(index, bpm, rate)
      const level = Number(row[index]) / 9
      // An open hat chokes when the next closed hat plays, as on the hardware.
      const length = name === 'openHat' ? Math.round(step * 2 * rate) : sound.length
      const fade = Math.round(0.004 * rate)
      for (let i = 0; i < length && start + i < frames; i++) {
        const choke = Math.min(1, (length - i) / fade)
        left[start + i] += sound[i] * level * gainLeft * choke * 0.5
        right[start + i] += sound[i] * level * gainRight * choke * 0.5
      }
    }
  }

  // Normalise both channels together so the stereo image holds.
  let max = 0
  for (let i = 0; i < frames; i++) max = Math.max(max, Math.abs(left[i]), Math.abs(right[i]))
  for (let i = 0; i < frames; i++) {
    left[i] = Math.tanh((left[i] / max) * 1.2) * 0.89
    right[i] = Math.tanh((right[i] / max) * 1.2) * 0.89
  }
  return [left, right]
}
