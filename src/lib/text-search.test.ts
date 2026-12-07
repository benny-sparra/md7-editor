import { describe, expect, it } from 'vitest'

import { matchesEveryWord, searchWords } from '@/lib/text-search'

describe('searchWords', () => {
  it('splits a query into lower-case words', () => {
    expect(searchWords('  Kick   808\tDRUMS ')).toEqual(['kick', '808', 'drums'])
    expect(searchWords('')).toEqual([])
    expect(searchWords(' \n ')).toEqual([])
  })
})

describe('matchesEveryWord', () => {
  it('needs every word somewhere in the texts, ignoring case', () => {
    const words = searchWords('kick 808')
    expect(matchesEveryWord(words, ['Kick 01', 'drums', '808'])).toBe(true)
    expect(matchesEveryWord(words, ['KICK_808.WAV'])).toBe(true)
    expect(matchesEveryWord(words, ['Kick 01', 'drums'])).toBe(false)
  })

  it('matches everything with no words, and skips missing texts', () => {
    expect(matchesEveryWord([], [])).toBe(true)
    expect(matchesEveryWord(searchWords('pad'), [null, undefined, '', 'Warm Pad'])).toBe(true)
    expect(matchesEveryWord(searchWords('pad'), [null, undefined])).toBe(false)
  })

  it('lets a word pass by another rule', () => {
    const isTwelve = (word: string) => word === '12'
    expect(matchesEveryWord(searchWords('12 pad'), ['Pad'], isTwelve)).toBe(true)
    expect(matchesEveryWord(searchWords('13 pad'), ['Pad'], isTwelve)).toBe(false)
  })

  it('copes with a huge query and huge texts', () => {
    const words = searchWords('a '.repeat(10_000))
    expect(words).toHaveLength(10_000)
    expect(matchesEveryWord(words, ['b'.repeat(100_000) + 'a'])).toBe(true)
  })
})
