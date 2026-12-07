/**
 * Building a kit from roles (docs/plan/tagging.md §7): a template names a role for each of the 13
 * keys, and a fill takes, for each key, the next sample with that role from a source.
 */
import { KIT_KEYS } from '@/lib/card/types'
import type { SampleRole } from '@/lib/workspace/types'

export const KIT_TEMPLATE_IDS = ['general-midi', 'electronic'] as const

export type KitTemplateId = (typeof KIT_TEMPLATE_IDS)[number]

/**
 * The role of each key, C4 to C5. The keys line up with notes 36–48 of the General MIDI drum map,
 * which puts the hats on the black keys.
 */
export const KIT_TEMPLATES: Readonly<Record<KitTemplateId, readonly SampleRole[]>> = {
  'general-midi': [
    'kick',
    'rim',
    'snare',
    'clap',
    'snare',
    'tom',
    'closed-hat',
    'tom',
    'closed-hat',
    'tom',
    'open-hat',
    'tom',
    'tom',
  ],
  electronic: [
    'kick',
    'rim',
    'snare',
    'clap',
    'snare',
    'tom',
    'closed-hat',
    'perc',
    'closed-hat',
    'cymbal',
    'open-hat',
    'fx',
    'bass',
  ],
}

/** A sample a fill can pick: its id and role, in the order the source lists it. */
export interface FillCandidate {
  id: string
  role?: SampleRole
}

export interface KitFillPlan {
  /** For each key, the sample to put there, or null to leave the key as it was. */
  picks: (string | null)[]
  /** Keys whose role the source ran out of, so they were left as they were. */
  missing: number[]
}

/** A random in [0, 1) that gives the same run for the same `seed` (mulberry32), for Shuffle. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** `items` in a random order, by Fisher–Yates with `random` (0 ≤ r < 1). */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

/**
 * Fills `template`'s keys from `candidates`: each key takes the next sample with its role not
 * already used in this fill, in the candidates' order, or a random one when `random` is given
 * (Shuffle). A key whose role runs out is left as it was and listed in `missing`.
 */
export function planKitFill(
  template: readonly SampleRole[],
  candidates: readonly FillCandidate[],
  random?: () => number,
): KitFillPlan {
  if (template.length !== KIT_KEYS) {
    throw new RangeError(`a template has ${KIT_KEYS} keys, not ${template.length}`)
  }
  const byRole = new Map<SampleRole, string[]>()
  for (const { id, role } of candidates) {
    if (role) byRole.set(role, [...(byRole.get(role) ?? []), id])
  }
  if (random) for (const [role, ids] of byRole) byRole.set(role, shuffled(ids, random))

  const used = new Set<string>()
  const picks: (string | null)[] = []
  const missing: number[] = []
  template.forEach((role, key) => {
    const pick = byRole.get(role)?.find((id) => !used.has(id))
    if (pick === undefined) {
      picks.push(null)
      missing.push(key)
      return
    }
    used.add(pick)
    picks.push(pick)
  })
  return { picks, missing }
}

/**
 * The sample to swap `current` for (tagging.md §7): the next one after it among `candidates`, all
 * of one role, going round to the first. Undefined when there is no other.
 */
export function nextSwap(candidates: readonly string[], current: string | undefined) {
  const others = candidates.filter((id) => id !== current)
  if (others.length === 0) return undefined
  const at = current === undefined ? -1 : candidates.indexOf(current)
  if (at === -1) return others[0]
  return candidates.slice(at + 1).find((id) => id !== current) ?? others[0]
}
