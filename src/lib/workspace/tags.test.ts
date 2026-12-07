import { describe, expect, it } from 'vitest'

import { matchesQuery, normaliseTags, tagKey } from './samples-shared'
import {
  countFacets,
  countRoles,
  countTags,
  facetTags,
  findLikelyDuplicates,
  hasTag,
  looseTagKey,
  queryAfterTagChange,
  removeTag,
  knownTag,
  renameTag,
  tagStates,
  TAGS_BY_NAME_MAX,
  topTags,
  withFacet,
} from './tags'
import type { LibrarySample } from './types'

const sample = (tags: string[], name = 'Sample'): LibrarySample => ({
  id: name,
  name,
  source: { fileName: `${name}.wav`, info: null },
  md7: { info: {} as LibrarySample['md7']['info'], bytes: 0 },
  tags,
  addedAt: 0,
})

describe('tag case', () => {
  it('compares tags trimmed and without case', () => {
    expect(tagKey('  Kick ')).toBe('kick')
  })

  it('keeps the first spelling and drops blanks and repeats in any case', () => {
    expect(normaliseTags([' Kick', 'kick', '', '  ', 'KICK ', 'Snare', 'snare'])).toEqual([
      'Kick',
      'Snare',
    ])
  })

  it('splits at commas, so no tag holds one', () => {
    expect(normaliseTags(['drums, 808', ' Kick ,kick,, ', 'DRUMS'])).toEqual([
      'drums',
      '808',
      'Kick',
    ])
    expect(normaliseTags([',', ' , , '])).toEqual([])
  })

  it('copes with hostile text', () => {
    const huge = 'x'.repeat(100_000)
    expect(normaliseTags([huge, huge.toUpperCase()])).toEqual([huge])
    expect(normaliseTags([','.repeat(10_000)])).toEqual([])
    expect(normaliseTags(['a\u0000b', '<b>x</b>', '../..', '\u202Eevil'])).toEqual([
      'a\u0000b',
      '<b>x</b>',
      '../..',
      '\u202Eevil',
    ])
  })
})

describe('matchesQuery', () => {
  const kick = sample(['808', 'Kick'], 'Kick 1')
  const loop = sample(['808', 'loop'], 'Break')

  it('requires every tag in `tags`, without case', () => {
    expect(matchesQuery(kick, { tags: ['808'] })).toBe(true)
    expect(matchesQuery(kick, { tags: ['808', 'kick'] })).toBe(true)
    expect(matchesQuery(loop, { tags: ['808', 'kick'] })).toBe(false)
  })

  it('excludes a sample with any tag in `notTags`', () => {
    expect(matchesQuery(loop, { notTags: ['LOOP'] })).toBe(false)
    expect(matchesQuery(kick, { notTags: ['loop', '909'] })).toBe(true)
    expect(matchesQuery(kick, { tags: ['808'], notTags: ['808'] })).toBe(false)
  })

  it('needs every word of the text, each in the name, the file name or a tag', () => {
    expect(matchesQuery(kick, { text: '808 kick' })).toBe(true)
    expect(matchesQuery(kick, { text: '  KICK\t1 ' })).toBe(true)
    expect(matchesQuery(loop, { text: '808 kick' })).toBe(false)
    expect(matchesQuery(loop, { text: ' ' })).toBe(true)
  })

  it('combines tags with text, which still matches tags as well as names', () => {
    expect(matchesQuery(kick, { text: 'kick', notTags: ['loop'] })).toBe(true)
    expect(matchesQuery(loop, { text: 'LOO', tags: ['808'] })).toBe(true)
    expect(matchesQuery(loop, { text: 'kick', tags: ['808'] })).toBe(false)
    expect(matchesQuery(kick, { tags: [], notTags: [] })).toBe(true)
  })
})

describe('countTags', () => {
  it('counts each tag once per sample in any case, under its most used spelling', () => {
    expect(
      countTags([
        sample(['kick', '808']),
        sample(['Kick']),
        sample(['Kick', 'Drums']),
        sample(['tr808']),
      ]),
    ).toEqual([
      { tag: '808', count: 1 },
      { tag: 'Drums', count: 1 },
      { tag: 'Kick', count: 3 },
      { tag: 'tr808', count: 1 },
    ])
  })

  it('breaks a tie of spellings with the first one seen, and sorts numbers naturally', () => {
    expect(countTags([sample(['kit 10', 'Hat']), sample(['kit 2', 'hat'])])).toEqual([
      { tag: 'Hat', count: 2 },
      { tag: 'kit 2', count: 1 },
      { tag: 'kit 10', count: 1 },
    ])
  })
})

describe('facetTags', () => {
  const library = [
    sample(['808', 'kick'], 'Kick 1'),
    sample(['808', 'kick', 'loud'], 'Kick 2'),
    sample(['808', 'loop'], 'Break'),
    sample(['909', 'kick'], 'Kick 3'),
  ]
  const counts = (query: Parameters<typeof facetTags>[1]) =>
    Object.fromEntries(facetTags(library, query).map(({ tag, count }) => [tag, count]))

  it('counts every sample with no filters', () => {
    expect(counts({})).toEqual({ '808': 3, '909': 1, kick: 3, loop: 1, loud: 1 })
  })

  it('applies the other filters to each tag but ignores its own state', () => {
    // 808 required: kick on two of the 808 samples; 808 itself still counts all three.
    expect(counts({ tags: ['808'] })).toEqual({ '808': 3, '909': 0, kick: 2, loop: 1, loud: 1 })
    // kick excluded too: 808 drops to the loop; kick counts what requiring it instead would leave.
    expect(counts({ tags: ['808'], notTags: ['KICK'] })).toEqual({
      '808': 1,
      '909': 0,
      kick: 2,
      loop: 1,
      loud: 0,
    })
  })

  it('applies the search text', () => {
    expect(counts({ text: 'kick 1' })).toEqual({ '808': 1, '909': 0, kick: 1, loop: 0, loud: 0 })
  })
})

describe('topTags', () => {
  it('takes the most used, ties in natural order', () => {
    expect(
      topTags(
        [
          { tag: 'b', count: 2 },
          { tag: 'a', count: 2 },
          { tag: 'c', count: 5 },
          { tag: 'd', count: 1 },
        ],
        3,
      ),
    ).toEqual([
      { tag: 'c', count: 5 },
      { tag: 'a', count: 2 },
      { tag: 'b', count: 2 },
    ])
  })
})

describe('findLikelyDuplicates', () => {
  it('ignores case, spaces, punctuation, symbols and accents', () => {
    expect(looseTagKey('TR-808')).toBe('tr808')
    expect(looseTagKey(' tr_808 ')).toBe('tr808')
    expect(looseTagKey('Café & Bar!')).toBe('cafebar')
  })

  it('groups the likely duplicates, the most used first, and leaves the rest alone', () => {
    expect(
      findLikelyDuplicates([
        { tag: '808', count: 9 },
        { tag: 'Hi Hat', count: 2 },
        { tag: 'hihat', count: 5 },
        { tag: 'hi-hat', count: 1 },
        { tag: 'TR-808', count: 4 },
        { tag: 'tr808', count: 6 },
        { tag: '!!!', count: 1 },
        { tag: '???', count: 1 },
      ]),
    ).toEqual([
      [
        { tag: 'hihat', count: 5 },
        { tag: 'Hi Hat', count: 2 },
        { tag: 'hi-hat', count: 1 },
      ],
      [
        { tag: 'tr808', count: 6 },
        { tag: 'TR-808', count: 4 },
      ],
    ])
  })

  it('finds none in a tidy list', () => {
    expect(findLikelyDuplicates([{ tag: 'kick', count: 1 }])).toEqual([])
  })
})

describe('renaming and removing a tag', () => {
  it('renames a tag in place, in any case', () => {
    expect(renameTag(['Drums', 'kick', 'loop'], 'KICK', 'Kick')).toEqual(['Drums', 'Kick', 'loop'])
    expect(renameTag(['a'], 'missing', 'b')).toEqual(['a'])
  })

  it('merges onto a tag the sample already has, at the earlier place, in the new spelling', () => {
    expect(renameTag(['808', 'kick', 'TR-808'], 'TR-808', '808')).toEqual(['808', 'kick'])
    expect(renameTag(['tr808', 'kick', '808'], 'tr808', 'TR808')).toEqual(['TR808', 'kick', '808'])
    expect(renameTag(['Kick', 'kik'], 'kik', 'kick')).toEqual(['kick'])
  })

  it('splits a new name with commas into the tags it lists', () => {
    expect(renameTag(['drums/808', 'kick'], 'drums/808', 'drums, 808')).toEqual([
      'drums',
      '808',
      'kick',
    ])
    expect(renameTag(['808', 'x'], 'x', '808, y')).toEqual(['808', 'y'])
  })

  it('leaves the tags as they are for a blank name', () => {
    expect(renameTag(['a', 'b'], 'a', '  ')).toEqual(['a', 'b'])
  })

  it('removes a tag in any case', () => {
    expect(removeTag(['Kick', 'loop'], 'kick')).toEqual(['loop'])
    expect(hasTag(['Kick'], ' KICK')).toBe(true)
    expect(hasTag(['Kick'], 'snare')).toBe(false)
  })

  it('moves a filter on the old tag to the new one, or drops it', () => {
    const query = { text: 'k', tags: ['tr808', 'kick'], notTags: ['Loop'] }
    expect(queryAfterTagChange(query, 'TR808', '808')).toEqual({
      text: 'k',
      tags: ['808', 'kick'],
      notTags: ['Loop'],
    })
    expect(queryAfterTagChange(query, 'loop', null)).toEqual({ text: 'k', tags: ['tr808', 'kick'] })
    expect(queryAfterTagChange({ tags: ['kick'] }, 'kick', 'kick')).toEqual({ tags: ['kick'] })
    expect(queryAfterTagChange({ tags: ['a', 'b'] }, 'a', 'B')).toEqual({ tags: ['B'] })
  })
})

describe('countRoles', () => {
  const wav = { frames: 100, sampleRate: 48_000, channels: 1 } as LibrarySample['md7']['info']
  const withRole = (name: string, tags: string[], role?: LibrarySample['role']) => ({
    ...sample(tags, name),
    md7: { info: wav, bytes: 0 },
    ...(role ? { role } : {}),
  })
  const samples = [
    withRole('Kick', ['808'], 'kick'),
    withRole('Kick 2', ['909'], 'kick'),
    withRole('Snare', ['808'], 'snare'),
    withRole('Thing', ['808']),
  ]

  it('counts each role against the rest of the query, ignoring the role filter', () => {
    const counts = countRoles(samples, { tags: ['808'], role: 'snare' })
    expect(counts.kick).toBe(1)
    expect(counts.snare).toBe(1)
    expect(counts.none).toBe(1)
    expect(counts.tom).toBe(0)
    expect(countRoles(samples, {}).kick).toBe(2)
  })

  it('counts each facet as if it were turned on, its partner off', () => {
    expect(withFacet(['one-shot', 'mono'], 'loop')).toEqual(['mono', 'loop'])
    expect(withFacet(['mono'], 'mono')).toEqual(['mono'])
    const counts = countFacets(samples, { facets: ['loop'] })
    expect(counts['one-shot']).toBe(4)
    expect(counts.loop).toBe(0)
    expect(counts.stereo).toBe(0)
    expect(countFacets(samples, { tags: ['909'] }).mono).toBe(1)
  })
})

describe('tagStates', () => {
  const known = [
    { tag: 'kick', count: 5 },
    { tag: '808', count: 2 },
    { tag: 'Loop', count: 9 },
  ]

  it('says whether all, some or none of the targets carry each tag, in name order', () => {
    const targets = [sample(['KICK', '808']), sample(['kick', 'dusty'])]
    expect(tagStates(known, targets)).toEqual([
      { tag: '808', state: 'some' },
      { tag: 'dusty', state: 'some' },
      { tag: 'kick', state: 'all' },
      { tag: 'Loop', state: 'none' },
    ])
  })

  it('filters without case and lists nothing for a tag no one has', () => {
    expect(tagStates(known, [sample([])], 'LO').map(({ tag }) => tag)).toEqual(['Loop'])
    expect(tagStates(known, [sample([])], 'snare')).toEqual([])
    expect(tagStates(known, [sample([])], '  ')).toHaveLength(3)
  })

  it('puts the most used first once there are more than twenty', () => {
    const many = Array.from({ length: TAGS_BY_NAME_MAX + 1 }, (_, index) => ({
      tag: `t${index}`,
      count: index === 7 ? 50 : 1,
    }))
    const listed = tagStates(many, []).map(({ tag }) => tag)
    expect(listed.slice(0, 3)).toEqual(['t7', 't0', 't1'])
    expect(tagStates(many.slice(0, TAGS_BY_NAME_MAX), [])[0]?.tag).toBe('t0')
  })

  it('finds the spelling the Library uses', () => {
    expect(knownTag(known, ' LOOP ')).toBe('Loop')
    expect(knownTag(known, 'snare')).toBeUndefined()
  })
})
