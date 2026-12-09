/**
 * Tag crates on the Kit screen (docs/plan/tagging.md §8): the tags and roles of the Library samples
 * behind a Set's slots, with how many slots carry each, so the crate can show just one of them.
 */
import { countTags, hasTag, type TagCount } from './tags'
import { SAMPLE_ROLES, type LibrarySample, type SampleRole } from './types'

/** One crate: the slots whose sample carries a tag, or has a role. */
export type TagCrate = { kind: 'tag'; tag: string } | { kind: 'role'; role: SampleRole }

export interface TagCrates {
  /** In name order. */
  tags: TagCount[]
  /** In the roles' own order, only those some slot has. */
  roles: { role: SampleRole; count: number }[]
}

/** The crates `samples` (one per slot, so a sample in two slots counts twice) can be sorted into. */
export function tagCrates(samples: readonly Pick<LibrarySample, 'tags' | 'role'>[]): TagCrates {
  const roles = SAMPLE_ROLES.map((role) => ({
    role,
    count: samples.filter((sample) => sample.role === role).length,
  })).filter(({ count }) => count > 0)
  return { tags: countTags(samples), roles }
}

/** Whether `sample` belongs in `crate`. Tags compare without case. */
export function inTagCrate(
  sample: Pick<LibrarySample, 'tags' | 'role'> | undefined,
  crate: TagCrate,
): boolean {
  if (!sample) return false
  return crate.kind === 'tag' ? hasTag(sample.tags, crate.tag) : sample.role === crate.role
}

/** `crate` as a select's value, and back. */
export const crateValue = (crate: TagCrate) =>
  crate.kind === 'tag' ? `tag:${crate.tag}` : `role:${crate.role}`

export function parseCrateValue(value: string): TagCrate | null {
  if (value.startsWith('tag:')) return { kind: 'tag', tag: value.slice(4) }
  const role = value.slice(5) as SampleRole
  return value.startsWith('role:') && SAMPLE_ROLES.includes(role) ? { kind: 'role', role } : null
}
