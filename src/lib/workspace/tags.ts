/**
 * Rules for tidying the Library's tags (docs/plan/tagging.md §4): counting them, finding likely
 * duplicates, and renaming or removing one on a sample's list. Tags compare without case
 * (`tagKey`), so `Kick` and `kick` are one tag.
 */
import { normaliseTags, tagKey } from './samples-shared'
import type { LibrarySample, SampleQuery } from './types'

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
