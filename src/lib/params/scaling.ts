/**
 * The sound engine's conversions from raw 0..127 wire values to physical units, exactly as Board
 * C's AMY bridge applies them (ref 04 §2 and §5). Results are unrounded.
 */

/** Filter cutoff in Hz: `65 × 2^(v × 7.53 / 127)`, 65 Hz .. ~12 kHz (ref 04 §2). */
export function cutoffHz(v: number): number {
  return 65 * 2 ** ((v * 7.53) / 127)
}

/** Resonance as Q: `0.7 × 2^(v / 32)`, 0.70 .. ~10.9 (ref 04 §2). */
export function resonanceQ(v: number): number {
  return 0.7 * 2 ** (v / 32)
}

/** Attack time in ms: `v × 2000 / 127` (ref 04 §2). */
export function attackMs(v: number): number {
  return (v * 2000) / 127
}

/** Decay or release time in ms: `v × 3000 / 127` (ref 04 §2). */
export function decayReleaseMs(v: number): number {
  return (v * 3000) / 127
}

/** Filter envelope depth in octaves: `v × 5 / 127` (ref 04 §2). */
export function filterEnvOctaves(v: number): number {
  return (v * 5) / 127
}

/** Filter LFO sweep depth in octaves either side of the cutoff: `v × 2 / 127` (ref 04 §2). */
export function filterLfoOctaves(v: number): number {
  return (v * 2) / 127
}
