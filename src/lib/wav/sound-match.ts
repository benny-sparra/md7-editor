/**
 * Comparing sounds (docs/plan/tagging.md §5.1): order samples by how alike they sound, and suggest
 * a role from the nearest samples whose role the user confirmed, with simple rules standing in
 * while a role has too few. Pure, so the accuracy test (`role-accuracy.test.ts`)
 * runs the same code as the app.
 */
import type { SampleRole } from '@/lib/workspace/types'
import type { SoundFeatures } from '@/lib/wav/features'

/** The numbers compared, each on a scale where equal steps sound about equally far apart. */
function vector(features: SoundFeatures): number[] {
  return [
    Math.log2(Math.max(features.centroid, 20)),
    features.flatness,
    features.low,
    Math.log10(features.attack + 0.001),
    Math.log10(features.decay + 0.001),
    Math.min(features.hits, 5),
    ...features.bands,
  ]
}

/** The scalar features count once each; the bands together count as two. */
const SCALARS = 6
const BANDS_WEIGHT = 2
/**
 * The least spread each number is scaled by, in `vector`'s units: about the smallest difference
 * worth hearing (a quarter octave of brightness, a third more decay). It keeps a small pool, such
 * as three hats to swap between, from making a trifle look large.
 */
const MIN_SPREAD = [0.25, 0.05, 0.05, 0.3, 0.12, 0.5]
const MIN_BAND_SPREAD = 0.02

/**
 * A distance between features, scaled across `pool` so no one feature dominates: each number is
 * measured in standard deviations of the pool, or its least spread if that's larger.
 */
export function soundDistance(pool: readonly SoundFeatures[]) {
  const vectors = pool.map(vector)
  const size = vectors[0]?.length ?? 0
  const spread = Array.from({ length: size }, (_, dim) => {
    const values = vectors.map((each) => each[dim])
    const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1)
    const variance =
      values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(values.length, 1)
    return Math.max(Math.sqrt(variance), MIN_SPREAD[dim] ?? MIN_BAND_SPREAD)
  })
  const weight = (dim: number) => (dim < SCALARS ? 1 : BANDS_WEIGHT / (size - SCALARS))
  return (a: SoundFeatures, b: SoundFeatures) => {
    const x = vector(a)
    const y = vector(b)
    let sum = 0
    for (let dim = 0; dim < size; dim++) sum += weight(dim) * ((x[dim] - y[dim]) / spread[dim]) ** 2
    return Math.sqrt(sum)
  }
}

/**
 * The ids of `others` from the closest-sounding to `target` to the furthest, scaled across them all.
 * Ties keep `others`' order.
 */
export function bySound(
  target: SoundFeatures,
  others: readonly { id: string; features: SoundFeatures }[],
): string[] {
  const distance = soundDistance([target, ...others.map((other) => other.features)])
  return others
    .map((other, index) => ({ id: other.id, index, away: distance(target, other.features) }))
    .sort((a, b) => a.away - b.away || a.index - b.index)
    .map((each) => each.id)
}

/** A sample whose role the user chose or accepted, which may vote. */
export interface ConfirmedSound {
  features: SoundFeatures
  role: SampleRole
}

export interface SoundThresholds {
  /** How many of the nearest confirmed samples vote. */
  neighbours: number
  /** A role needs this many confirmed samples before its samples vote. */
  minConfirmed: number
  /** The winning role's share of the weighted vote, 0–1. */
  minShare: number
  /** The furthest the nearest winning sample may be, in pooled standard deviations. */
  maxDistance: number
}

/**
 * Provisional, from the generated drums (`src/test/fixtures/drums.ts`): the accuracy test sets the
 * real ones (tagging.md §5.1) before sound suggestions are shown anywhere.
 */
export const SOUND_THRESHOLDS: SoundThresholds = {
  neighbours: 5,
  minConfirmed: 5,
  minShare: 0.6,
  maxDistance: 2.5,
}

/**
 * The role simple rules give a sound, for roles with too few confirmed samples to vote. Only the
 * five drum roles the accuracy bar covers; anything unclear gets none.
 */
export function roleByRules(features: SoundFeatures): SampleRole | undefined {
  const { centroid, flatness, low, decay, hits } = features
  if (low >= 0.5) return 'kick'
  if (hits >= 3 && low < 0.2) return 'clap'
  if (centroid >= 6_000 && low < 0.05 && flatness < 0.35) {
    return decay < 0.15 ? 'closed-hat' : 'open-hat'
  }
  if (flatness >= 0.35 && low < 0.2) return 'snare'
  return undefined
}

/**
 * The role `target` sounds like (tagging.md §5.1): the nearest `neighbours` confirmed samples vote,
 * weighted by closeness. The vote counts when the winning role has at least `minConfirmed`
 * samples, `minShare` of the vote, and a sample within `maxDistance`. Otherwise the rules may
 * suggest a role, but only one with too few confirmed samples to vote. Undefined when neither is
 * sure.
 */
export function roleBySound(
  target: SoundFeatures,
  confirmed: readonly ConfirmedSound[],
  thresholds: SoundThresholds = SOUND_THRESHOLDS,
): SampleRole | undefined {
  const counts = new Map<SampleRole, number>()
  for (const { role } of confirmed) counts.set(role, (counts.get(role) ?? 0) + 1)
  const enough = (role: SampleRole) => (counts.get(role) ?? 0) >= thresholds.minConfirmed

  if (confirmed.length > 0) {
    const distance = soundDistance([target, ...confirmed.map((each) => each.features)])
    const nearest = confirmed
      .map((each) => ({ role: each.role, away: distance(target, each.features) }))
      .sort((a, b) => a.away - b.away)
      .slice(0, thresholds.neighbours)
    const votes = new Map<SampleRole, number>()
    let total = 0
    for (const { role, away } of nearest) {
      const weight = 1 / (away + 1e-6)
      votes.set(role, (votes.get(role) ?? 0) + weight)
      total += weight
    }
    const [winner, weight] = [...votes].sort((a, b) => b[1] - a[1])[0]
    const closest = nearest.find((each) => each.role === winner)!.away
    if (
      enough(winner) &&
      weight / total >= thresholds.minShare &&
      closest <= thresholds.maxDistance
    ) {
      return winner
    }
  }
  const ruled = roleByRules(target)
  return ruled && !enough(ruled) ? ruled : undefined
}
