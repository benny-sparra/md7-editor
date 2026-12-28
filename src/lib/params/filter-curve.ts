/**
 * The filter's response as a line to draw: which frequencies it lets through, and the peak its
 * resonance adds. It uses the engine's cutoff and Q (`scaling.ts`) in textbook two-pole responses,
 * so it shows the filter's shape and isn't a measurement of the MD-7.
 */
import { cutoffHz, resonanceQ } from './scaling'

const WIDTH = 400
export const FILTER_CURVE_HEIGHT = 180
const LOW_HZ = 20
const OCTAVES = Math.log2(20_000 / LOW_HZ)
const STEP = 4

/** The height of a level: room for the highest peak (about 21 dB) at the top, 54 dB down at the foot. */
const heightOf = (db: number) => 8 + (24 - db) * 2.2

/** The gain in dB of filter `type` (0..3: LP12, LP24, BP, HP) at `ratio` times its cutoff. */
export function filterGainDb(type: number, ratio: number, q: number): number {
  const square = ratio * ratio
  const twoPole = 1 / Math.hypot(1 - square, ratio / q)
  const gain =
    type === 1
      ? // The second pair of poles has no peak of its own.
        twoPole / Math.sqrt(1 + square * square)
      : type === 2
        ? (ratio / q) * twoPole
        : type === 3
          ? square * twoPole
          : twoPole
  return 20 * Math.log10(gain)
}

/** The path of the response in a 400 × 180 view box, from 20 Hz to 20 kHz. */
export function filterCurvePath(type: number, cutoff: number, resonance: number): string {
  const centre = cutoffHz(cutoff)
  const q = resonanceQ(resonance)
  const points = Array.from({ length: WIDTH / STEP + 1 }, (_, i) => {
    const x = i * STEP
    const hz = LOW_HZ * 2 ** ((x / WIDTH) * OCTAVES)
    return `${x} ${heightOf(filterGainDb(type, hz / centre, q)).toFixed(1)}`
  })
  return `M ${points.join(' L ')}`
}
