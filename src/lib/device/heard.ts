/**
 * What the browser's players are sending to the speakers, so the picture can move with the sound.
 * Each player connects to `speakers(context)` in place of the context's own destination.
 */
import type { AudioContextLike } from './types'

/** Fills `into` with the latest samples; false when there's nothing to read. */
type ReadOutput = (into: Float32Array<ArrayBuffer>) => boolean

/** How many samples are read at once: about 43 ms at 48 kHz, so no frame's peak is missed. */
export const HEARD_INPUT = 2048

/** How quickly the level joins a louder sound, and falls away after it (time constants). */
const RISE_MS = 25
const FALL_MS = 320
/** Below this the level is at rest. */
const REST = 0.004

const outputs = new Set<ReadOutput>()
const listeners = new Set<() => void>()
const taps = new WeakMap<AudioContext, AnalyserNode>()

/** Listens in on an output until the returned function is called. */
export function addOutput(read: ReadOutput): () => void {
  outputs.add(read)
  return () => outputs.delete(read)
}

/** Where a player connects a sound it's about to start: the speakers, by way of a meter. */
export function speakers(context: AudioContextLike): unknown {
  for (const listener of listeners) listener()
  // Tests pass a fake context, which has nothing to measure.
  if (typeof AudioContext === 'undefined' || !(context instanceof AudioContext)) {
    return context.destination
  }
  let tap = taps.get(context)
  if (!tap) {
    const meter = new AnalyserNode(context, { fftSize: HEARD_INPUT })
    meter.connect(context.destination)
    const remove = addOutput((into) => {
      // A paused context would go on giving its last samples.
      if (context.state !== 'running') return false
      meter.getFloatTimeDomainData(into)
      return true
    })
    context.addEventListener('statechange', () => {
      if (context.state === 'closed') remove()
    })
    taps.set(context, meter)
    tap = meter
  }
  return tap
}

/** Calls `listener` as each sound starts. Returns a function that stops it. */
export function onSound(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The furthest any sample is from silence. */
export function peakOf(samples: Float32Array): number {
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  return peak
}

/** The loudest peak across the players now, 0 for silence. `scratch` is written over. */
export function heardPeak(scratch: Float32Array<ArrayBuffer>): number {
  let peak = 0
  for (const read of outputs) if (read(scratch)) peak = Math.max(peak, peakOf(scratch))
  return peak
}

/**
 * Moves a level (0 at rest, 1 full) towards a peak. It rises at once and falls slowly, so fast
 * playing holds a steady light rather than flashing (WCAG 2.3.1).
 */
export function followPeak(level: number, peak: number, elapsedMs: number): number {
  const target = Math.min(1, Math.sqrt(peak) * 1.05)
  const next =
    target + (level - target) * Math.exp(-elapsedMs / (target > level ? RISE_MS : FALL_MS))
  return next < REST ? 0 : next
}
