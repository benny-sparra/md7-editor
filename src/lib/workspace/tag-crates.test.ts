import { describe, expect, it } from 'vitest'

import { crateValue, inTagCrate, parseCrateValue, tagCrates } from '@/lib/workspace/tag-crates'

const kick = { tags: ['808', 'Drums'], role: 'kick' as const }
const kick2 = { tags: ['808'], role: 'kick' as const }
const hat = { tags: ['drums'], role: 'closed-hat' as const }
const pad = { tags: [] }

describe('tagCrates', () => {
  it('counts the tags and roles of the slots’ samples, a sample per slot', () => {
    expect(tagCrates([kick, kick2, hat, pad, kick])).toEqual({
      tags: [
        { tag: '808', count: 3 },
        // Two spellings are one tag, shown as the most used.
        { tag: 'Drums', count: 3 },
      ],
      roles: [
        { role: 'kick', count: 3 },
        { role: 'closed-hat', count: 1 },
      ],
    })
    expect(tagCrates([])).toEqual({ tags: [], roles: [] })
  })
})

describe('inTagCrate', () => {
  it('matches tags without case, and roles exactly', () => {
    expect(inTagCrate(hat, { kind: 'tag', tag: 'DRUMS' })).toBe(true)
    expect(inTagCrate(kick2, { kind: 'tag', tag: 'drums' })).toBe(false)
    expect(inTagCrate(kick, { kind: 'role', role: 'kick' })).toBe(true)
    expect(inTagCrate(hat, { kind: 'role', role: 'open-hat' })).toBe(false)
    // A slot with no Library sample is in no crate.
    expect(inTagCrate(undefined, { kind: 'tag', tag: '808' })).toBe(false)
  })
})

describe('crate values', () => {
  it('round-trips tags, even with a colon, and roles', () => {
    for (const crate of [
      { kind: 'tag', tag: 'role:kick' },
      { kind: 'tag', tag: '808' },
      { kind: 'role', role: 'open-hat' },
    ] as const) {
      expect(parseCrateValue(crateValue(crate))).toEqual(crate)
    }
  })

  it('reads anything else as no crate', () => {
    expect(parseCrateValue('')).toBeNull()
    expect(parseCrateValue('role:banjo')).toBeNull()
    expect(parseCrateValue('808')).toBeNull()
  })
})
