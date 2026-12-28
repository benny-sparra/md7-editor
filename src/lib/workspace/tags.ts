/**
 * Rules for tidying the Library's tags (docs/plan/tagging.md §4): counting them, finding likely
 * duplicates, and renaming or removing one on a sample's list. Tags compare without case
 * (`tagKey`), so `Kick` and `kick` are one tag.
 */
import type { MusicalKey } from '@/lib/wav/types'
import { FACET_PARTNER } from './facets'
import { matchesKey } from './music'
import { matchesQuery, normaliseTags, tagKey } from './samples-shared'
import {
  SAMPLE_FACETS,
  SAMPLE_ROLES,
  type LibrarySample,
  type SampleFacet,
  type SampleQuery,
  type SampleRole,
} from './types'

export interface TagCount {
  /** The spelling to show: the one most samples use, else the first one seen. */
  tag: string
  /** How many samples carry the tag, in any spelling. */
  count: number
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

/** Every tag the samples carry, with how many carry it, in natural order. */
export function countTags(samples: readonly Pick<LibrarySample, 'tags'>[]): TagCount[] {
  const byKey = new Map<string, { count: number; spellings: Map<string, number> }>()
  for (const sample of samples) {
    for (const tag of sample.tags) {
      const key = tagKey(tag)
      const entry = byKey.get(key) ?? { count: 0, spellings: new Map<string, number>() }
      entry.count++
      entry.spellings.set(tag, (entry.spellings.get(tag) ?? 0) + 1)
      byKey.set(key, entry)
    }
  }
  return [...byKey.values()]
    .map(({ count, spellings }) => {
      let tag = ''
      let most = 0
      // A Map keeps insertion order, so a tie goes to the spelling seen first.
      for (const [spelling, uses] of spellings) {
        if (uses > most) [tag, most] = [spelling, uses]
      }
      return { tag, count }
    })
    .sort((a, b) => collator.compare(a.tag, b.tag) || (a.tag < b.tag ? -1 : 1))
}

/**
 * Every tag the samples carry, counted the faceted way: a tag's count is how many samples carry it
 * and match every other part of `query` (the text and the other tags), ignoring the tag's own
 * state, so a chip says what turning it on would leave. Spellings and order are `countTags`'s.
 */
export function facetTags(samples: readonly LibrarySample[], query: SampleQuery): TagCount[] {
  const required = new Set((query.tags ?? []).map(tagKey))
  const excluded = new Set((query.notTags ?? []).map(tagKey))
  const counts = new Map<string, number>()
  const bump = (key: string) => counts.set(key, (counts.get(key) ?? 0) + 1)
  for (const sample of samples) {
    if (query.text && !matchesQuery(sample, { text: query.text })) continue
    const keys = new Set(sample.tags.map(tagKey))
    // A sample counts for one of its tags when, that tag's own state aside, it passes the filters:
    // it can lack no required tag but that one, and carry no excluded tag but that one.
    const missing = [...required].filter((key) => !keys.has(key))
    if (missing.length > 0) continue
    const blocking = [...excluded].filter((key) => keys.has(key))
    if (blocking.length === 0) keys.forEach(bump)
    else if (blocking.length === 1) bump(blocking[0])
  }
  return countTags(samples).map(({ tag }) => ({ tag, count: counts.get(tagKey(tag)) ?? 0 }))
}

/** The `limit` most used tags, most used first, ties in natural order. */
export function topTags(tags: readonly TagCount[], limit: number): TagCount[] {
  return [...tags]
    .sort((a, b) => b.count - a.count || collator.compare(a.tag, b.tag))
    .slice(0, limit)
}

/**
 * What a tag looks like once case, spaces, punctuation, symbols and accents are dropped, so
 * `TR-808`, `tr 808` and `TR808` look the same.
 */
export const looseTagKey = (tag: string) =>
  tagKey(tag)
    .normalize('NFKD')
    .replace(/[\p{P}\p{S}\p{Z}\p{M}\s]/gu, '')

/**
 * Groups of tags that are likely the same tag spelled differently. Each group has two or more,
 * the most used first: the tag to merge the others into. Groups come in the order of their first
 * tag. Nothing is merged here; the user decides.
 */
export function findLikelyDuplicates(tags: readonly TagCount[]): TagCount[][] {
  const groups = new Map<string, TagCount[]>()
  for (const entry of tags) {
    const key = looseTagKey(entry.tag)
    if (key === '') continue
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => [...group].sort((a, b) => b.count - a.count || collator.compare(a.tag, b.tag)))
    .sort((a, b) => collator.compare(a[0].tag, b[0].tag))
}

/** Whether `tags` carries `tag`, in any case. */
export const hasTag = (tags: readonly string[], tag: string) => {
  const key = tagKey(tag)
  return tags.some((each) => tagKey(each) === key)
}

/**
 * `tags` with `from` renamed to `to`, where `from` was, in any case. If the sample already
 * carries `to`, the two become one at the earlier place: that's a merge.
 */
export function renameTag(tags: readonly string[], from: string, to: string): string[] {
  const key = tagKey(from)
  const spelling = to.trim()
  if (spelling === '') return normaliseTags(tags)
  const toKey = tagKey(spelling)
  // The target's place keeps its new spelling, even if an older spelling of it came first.
  const renamed = tags.map((tag) => {
    const each = tagKey(tag)
    return each === key || each === toKey ? spelling : tag
  })
  return normaliseTags(renamed)
}

/** `tags` without `tag`, in any case. */
export const removeTag = (tags: readonly string[], tag: string): string[] => {
  const key = tagKey(tag)
  return tags.filter((each) => tagKey(each) !== key)
}

/**
 * `query` after `from` was renamed to `to`, or deleted when `to` is null: a filter on the old tag
 * moves to the new one, or goes.
 */
export function queryAfterTagChange(
  query: SampleQuery,
  from: string,
  to: string | null,
): SampleQuery {
  const key = tagKey(from)
  const move = (tags: readonly string[] | undefined) => {
    if (!tags?.some((tag) => tagKey(tag) === key)) return tags && [...tags]
    return normaliseTags(tags.flatMap((tag) => (tagKey(tag) !== key ? [tag] : to ? [to] : [])))
  }
  const { tags: _tags, notTags: _notTags, ...rest } = query
  const tags = move(query.tags)
  const notTags = move(query.notTags)
  return {
    ...rest,
    ...(tags?.length ? { tags } : {}),
    ...(notTags?.length ? { notTags } : {}),
  }
}

/**
 * How many samples each role filter would leave, the rest of `query` kept (tagging.md §5): the
 * count for `none` is the samples without a role.
 */
export function countRoles(
  samples: readonly LibrarySample[],
  query: SampleQuery,
): Record<SampleRole | 'none', number> {
  const { role: _role, ...rest } = query
  const counts = Object.fromEntries([...SAMPLE_ROLES, 'none'].map((role) => [role, 0])) as Record<
    SampleRole | 'none',
    number
  >
  for (const sample of samples) if (matchesQuery(sample, rest)) counts[sample.role ?? 'none']++
  return counts
}

/** `facets` with `facet` turned on, and the facet it can't hold with (`FACET_PARTNER`) off. */
export function withFacet(facets: readonly SampleFacet[], facet: SampleFacet): SampleFacet[] {
  const partner = FACET_PARTNER[facet]
  return [...facets.filter((each) => each !== facet && each !== partner), facet]
}

/** How many samples each facet would leave if it were turned on, the rest of `query` kept. */
export function countFacets(
  samples: readonly LibrarySample[],
  query: SampleQuery,
): Record<SampleFacet, number> {
  const facets = query.facets ?? []
  return Object.fromEntries(
    SAMPLE_FACETS.map((facet) => {
      const next = { ...query, facets: withFacet(facets, facet) }
      return [facet, samples.filter((sample) => matchesQuery(sample, next)).length]
    }),
  ) as Record<SampleFacet, number>
}

/** Every note, each in any scale, then major, then minor. */
export const ALL_KEYS: readonly MusicalKey[] = Array.from({ length: 12 }, (_, tonic) => [
  { tonic },
  { tonic, minor: false },
  { tonic, minor: true },
]).flat()

export interface KeyCount {
  key: MusicalKey
  count: number
}

/**
 * The keys the samples are in, from C up, each note first in any scale and then in major and
 * minor, with how many samples a filter on it would leave, the rest of `query` kept. `query.key`
 * is always among them, so a filter that no longer fits anything can be seen and turned off.
 */
export function countKeys(samples: readonly LibrarySample[], query: SampleQuery): KeyCount[] {
  const { key: chosen, ...rest } = query
  const all = samples.flatMap((sample) => sample.music?.key ?? [])
  const left = samples.filter((sample) => matchesQuery(sample, rest))
  return ALL_KEYS.filter(
    (key) =>
      all.some((each) => matchesKey(each, key)) ||
      (chosen?.tonic === key.tonic && chosen.minor === key.minor),
  ).map((key) => ({
    key,
    count: left.filter((sample) => matchesKey(sample.music?.key, key)).length,
  }))
}

/** Whether every target carries a tag, some do, or none do. */
export type TagState = 'all' | 'some' | 'none'

/** The tag picker lists up to this many tags by name; past it, the most used come first. */
export const TAGS_BY_NAME_MAX = 20

/**
 * What the tag picker lists (docs/plan/tagging.md §4.1): every tag in `known` plus any the targets
 * carry that `known` lacks, each with whether all, some or none of the targets carry it. Tags come
 * in name order, or most used first once there are more than `TAGS_BY_NAME_MAX` (decision 15).
 * With `filter`, only tags containing it, in any case.
 */
export function tagStates(
  known: readonly TagCount[],
  targets: readonly Pick<LibrarySample, 'tags'>[],
  filter = '',
): { tag: string; state: TagState }[] {
  const extra = countTags(targets).filter(({ tag }) => !known.some((each) => sameTag(each, tag)))
  const all = [...known, ...extra]
  const byName = (a: TagCount, b: TagCount) => collator.compare(a.tag, b.tag)
  all.sort(all.length > TAGS_BY_NAME_MAX ? (a, b) => b.count - a.count || byName(a, b) : byName)
  const needle = tagKey(filter)
  return all
    .filter(({ tag }) => tagKey(tag).includes(needle))
    .map(({ tag }) => {
      const having = targets.filter((sample) => hasTag(sample.tags, tag)).length
      const state = having === 0 ? 'none' : having === targets.length ? 'all' : 'some'
      return { tag, state }
    })
}

const sameTag = (entry: TagCount, tag: string) => tagKey(entry.tag) === tagKey(tag)

/** The spelling `known` already uses for `tag`, or `undefined` when it's a new tag. */
export const knownTag = (known: readonly TagCount[], tag: string) =>
  known.find((each) => sameTag(each, tag))?.tag
