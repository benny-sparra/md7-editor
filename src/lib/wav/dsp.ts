/**
 * Sample maths for conversion, as pure functions so they run without Web Audio. Channels are
 * planar `Float32Array`s of equal length, with full scale at ±1.
 */

const INT16_MAX = 32_767
const INT16_MIN = -32_768

/**
 * Triangular (TPDF) dither noise in LSBs, in (-1, 1): the sum of two independent uniform values.
 * `random` returns values in [0, 1), like `Math.random`.
 */
export const tpdfNoise = (random: () => number) => random() - random()

/**
 * Converts a float sample to 16-bit, adding `noise` LSBs (TPDF dither) before rounding and clipping
 * the result to the 16-bit range.
 */
export function floatToInt16(value: number, noise = 0): number {
  const scaled = Math.round(value * INT16_MAX + noise)
  if (scaled > INT16_MAX) return INT16_MAX
  if (scaled < INT16_MIN) return INT16_MIN
  return scaled
}

/** Averages the channels into one. */
export function mixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0]
  const length = channels[0]?.length ?? 0
  const mono = new Float32Array(length)
  for (const channel of channels) {
    for (let index = 0; index < length; index++) mono[index] += channel[index]
  }
  for (let index = 0; index < length; index++) mono[index] /= channels.length
  return mono
}

/** The largest absolute sample value across all channels. */
export function peak(channels: readonly Float32Array[]): number {
  let max = 0
  for (const channel of channels) {
    for (const value of channel) {
      const magnitude = Math.abs(value)
      if (magnitude > max) max = magnitude
    }
  }
  return max
}

/** Converts decibels relative to full scale to a linear amplitude. */
export const dbToLinear = (db: number) => 10 ** (db / 20)

/**
 * Scales every channel by the same gain so the loudest sample reaches `target` (linear, default
 * full scale). Silence is returned unchanged.
 */
export function normalisePeak(channels: readonly Float32Array[], target = 1): Float32Array[] {
  const loudest = peak(channels)
  if (loudest === 0) return [...channels]
  const gain = target / loudest
  return channels.map((channel) => channel.map((value) => value * gain))
}

/**
 * The frame range `[start, end)` that holds sound: from the first frame to the last frame where any
 * channel's magnitude exceeds `threshold` (linear). All silence gives `{ start: 0, end: 0 }`.
 */
export function soundBounds(
  channels: readonly Float32Array[],
  threshold: number,
): { start: number; end: number } {
  const length = channels[0]?.length ?? 0
  const loud = (frame: number) => channels.some((channel) => Math.abs(channel[frame]) > threshold)
  let start = 0
  while (start < length && !loud(start)) start++
  if (start === length) return { start: 0, end: 0 }
  let end = length
  while (end > start && !loud(end - 1)) end--
  return { start, end }
}

/** Removes leading and trailing frames at or below `threshold` (linear) on every channel. */
export function trimSilence(channels: readonly Float32Array[], threshold: number): Float32Array[] {
  const { start, end } = soundBounds(channels, threshold)
  return channels.map((channel) => channel.slice(start, end))
}
