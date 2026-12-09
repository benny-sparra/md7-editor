/**
 * The accuracy test for suggesting roles from sound (docs/plan/tagging.md §5.1): over a folder of
 * labelled one-shots, how often a suggestion is right (precision), how often there is one at all
 * (coverage), and what gets taken for what, for each role and each pair of thresholds. Each sample
 * is left out in turn and suggested from all the others, as if they were the user's confirmed
 * roles.
 *
 * It runs through Vitest, which resolves the app's `@/` imports. Point it at a folder kept outside
 * the repo, with one folder per role (`kick/`, `Snares/`, `closed-hat/`…, read as file names are)
 * holding 16-bit PCM WAVs:
 *
 *     SOUND_ROLES_DIR=/path/to/drums npx vitest run role-accuracy --silent=false
 */
import { roleBySound, SOUND_THRESHOLDS, type SoundThresholds } from '@/lib/wav/sound-match'
import type { SoundFeatures } from '@/lib/wav/features'
import type { SampleRole } from '@/lib/workspace/types'

export interface LabelledSound {
  name: string
  role: SampleRole
  features: SoundFeatures
}

/** The roles the bar covers (tagging.md decision 13), and the precision each needs. */
const BAR_ROLES: readonly SampleRole[] = ['kick', 'snare', 'clap', 'closed-hat', 'open-hat']
const BAR_PRECISION = 0.9

interface RoleScore {
  count: number
  suggested: number
  right: number
}

export interface Evaluation {
  thresholds: SoundThresholds
  byRole: Map<SampleRole, RoleScore>
  /** `actual → suggested`, for every wrong suggestion. */
  confusion: Map<string, number>
}

/** Leaves each sound out in turn and suggests its role from the rest. */
export function evaluate(
  sounds: readonly LabelledSound[],
  thresholds: SoundThresholds = SOUND_THRESHOLDS,
): Evaluation {
  const byRole = new Map<SampleRole, RoleScore>()
  const confusion = new Map<string, number>()
  sounds.forEach((sound, index) => {
    const score = byRole.get(sound.role) ?? { count: 0, suggested: 0, right: 0 }
    byRole.set(sound.role, score)
    score.count++
    const others = sounds.filter((_, other) => other !== index)
    const suggested = roleBySound(sound.features, others, thresholds)
    if (suggested === undefined) return
    score.suggested++
    if (suggested === sound.role) score.right++
    else {
      const key = `${sound.role} → ${suggested}`
      confusion.set(key, (confusion.get(key) ?? 0) + 1)
    }
  })
  return { thresholds, byRole, confusion }
}

const precision = ({ suggested, right }: RoleScore) => (suggested === 0 ? 1 : right / suggested)
const coverage = ({ count, suggested }: RoleScore) => (count === 0 ? 0 : suggested / count)

/**
 * Whether every bar role present is suggested at all, and right at least `BAR_PRECISION` of the
 * time it is.
 */
export function meetsBar({ byRole }: Evaluation): boolean {
  return BAR_ROLES.every((role) => {
    const score = byRole.get(role)
    return !score || (score.suggested > 0 && precision(score) >= BAR_PRECISION)
  })
}

const SHARES = [0.5, 0.6, 0.7, 0.8, 0.9]
const DISTANCES = [1, 1.5, 2, 2.5, 3, 4, Number.POSITIVE_INFINITY]

/** Every pair of thresholds tried, and the rules alone (no role has enough samples to vote). */
export function sweep(sounds: readonly LabelledSound[]): Evaluation[] {
  const rulesOnly = evaluate(sounds, {
    ...SOUND_THRESHOLDS,
    minConfirmed: Number.POSITIVE_INFINITY,
  })
  return [
    rulesOnly,
    ...SHARES.flatMap((minShare) =>
      DISTANCES.map((maxDistance) =>
        evaluate(sounds, { ...SOUND_THRESHOLDS, minShare, maxDistance }),
      ),
    ),
  ]
}

const percent = (value: number) => `${Math.round(value * 100)} %`

/** A Markdown report of `sweep`: one row per pair of thresholds, then the best pair's confusions. */
export function report(evaluations: readonly Evaluation[]): string {
  const roles = [...new Set(evaluations.flatMap(({ byRole }) => [...byRole.keys()]))]
  const label = ({ thresholds }: Evaluation) =>
    thresholds.minConfirmed === Number.POSITIVE_INFINITY
      ? 'rules only'
      : `share ${thresholds.minShare}, distance ${thresholds.maxDistance}`
  const lines = [
    `| Thresholds | Bar | ${roles.map((role) => `${role} right / covered`).join(' | ')} |`,
    `| --- | --- | ${roles.map(() => '---').join(' | ')} |`,
    ...evaluations.map((evaluation) => {
      const cells = roles.map((role) => {
        const score = evaluation.byRole.get(role)
        return score ? `${percent(precision(score))} / ${percent(coverage(score))}` : '–'
      })
      return `| ${label(evaluation)} | ${meetsBar(evaluation) ? 'met' : 'missed'} | ${cells.join(' | ')} |`
    }),
  ]
  const passing = evaluations.filter(meetsBar)
  const best = passing.sort((a, b) => covered(b) - covered(a))[0]
  lines.push('')
  if (!best) lines.push('No thresholds meet the bar.')
  else {
    lines.push(`Best that meets the bar: ${label(best)}, covering ${percent(covered(best))}.`)
    for (const [pair, count] of best.confusion) lines.push(`- ${pair}: ${count}`)
  }
  return `${lines.join('\n')}\n`
}

/** The share of all sounds that get a suggestion. */
function covered({ byRole }: Evaluation): number {
  let count = 0
  let suggested = 0
  for (const score of byRole.values()) {
    count += score.count
    suggested += score.suggested
  }
  return count === 0 ? 0 : suggested / count
}
