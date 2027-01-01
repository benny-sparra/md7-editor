import { describe, expect, it } from 'vitest'

import {
  PATCHES_MAX_BYTES,
  cardPatchChanges,
  mergeCardPatches,
  parseCardPatches,
  serialiseCardPatches,
  type EditedPatch,
} from './card-patches'
import { FACTORY_PATCHES } from './factory'
import { factoryPatchWire } from './wire'

const patch = (index: number, wire = 'v0a1Z'): EditedPatch => ({ index, name: `P${index}`, wire })

describe('patches.txt', () => {
  it('writes a header, then a line for each patch in order', () => {
    expect(serialiseCardPatches([patch(128), patch(3, 'v0a0.5Z')])).toBe(
      'MD7-PATCHES 1\n3 v0a0.5Z\n128 v0a1Z\n',
    )
    expect(serialiseCardPatches([])).toBe('MD7-PATCHES 1\n')
  })

  it('reads back what it wrote, with every patch edited, well within the MD-7’s limit', () => {
    const all = FACTORY_PATCHES.filter(({ index }) => index < 256).map((item) => ({
      index: item.index,
      name: item.name,
      wire: factoryPatchWire(item),
    }))
    const text = serialiseCardPatches(all)
    expect(text.length).toBeLessThan(PATCHES_MAX_BYTES * 0.75)
    expect(parseCardPatches(text)).toEqual({
      patches: new Map(all.map(({ index, wire }) => [index, wire])),
      foreign: false,
    })
  })

  it('skips comments and lines it can’t use, and takes the last of a repeated number', () => {
    const text =
      'MD7-PATCHES 1\r\n# mine\r\n\r\n5 v0a1Z\r\n5 v0a0Z\r\n256 v0a1Z\r\n9999 v0Z\r\n-1 v0Z\r\n6\r\n7  v0Z\r\nx'
    expect(parseCardPatches(text)).toEqual({ patches: new Map([[5, 'v0a0Z']]), foreign: false })
  })

  it.each(['', 'shopping list\n5 v0a1Z', 'MD7-PATCHES 2\n5 v0a1Z', '\0\0\0'])(
    'knows a file that isn’t its own: %j',
    (text) => {
      expect(parseCardPatches(text)).toEqual({ patches: new Map(), foreign: true })
    },
  )
})

describe('cardPatchChanges', () => {
  it('sorts patches into new or changed, already there, and back to factory', () => {
    const card = parseCardPatches('MD7-PATCHES 1\n9 v0a1Z\n1 v0a1Z\n2 v0a1Z\n4 v0a1Z\n')
    const edited = [patch(1), patch(2, 'v0a0.2Z'), patch(3)]
    expect(cardPatchChanges(card, edited)).toEqual({
      save: [edited[1], edited[2]],
      same: 1,
      drop: [4, 9],
    })
  })
})

describe('mergeCardPatches', () => {
  const ADD = { index: 3, wire: 'v0a1Z' }

  it('starts a file on a card with none, in number order', () => {
    expect(mergeCardPatches(null, [{ index: 128, wire: 'v0Z' }, ADD])).toEqual({
      text: 'MD7-PATCHES 1\n3 v0a1Z\n128 v0Z\n',
      conflicts: [],
      foreign: false,
    })
    expect(mergeCardPatches(null, [{ index: 3, wire: null }]).text).toBeNull()
  })

  it('changes only the patches asked for, and keeps every other line as it is', () => {
    const text = 'MD7-PATCHES 1\n# mine\n1 v0a0.1Z\n3 v0a0Z\n9 two words\n200 v0Z\n'
    expect(mergeCardPatches(text, [{ ...ADD, saved: 'v0a0Z' }]).text).toBe(
      'MD7-PATCHES 1\n# mine\n1 v0a0.1Z\n3 v0a1Z\n9 two words\n200 v0Z\n',
    )
    // Back to the factory's.
    expect(mergeCardPatches(text, [{ index: 3, wire: null, saved: 'v0a0Z' }]).text).toBe(
      'MD7-PATCHES 1\n# mine\n1 v0a0.1Z\n9 two words\n200 v0Z\n',
    )
  })

  it('writes nothing when the card has it all', () => {
    expect(mergeCardPatches('MD7-PATCHES 1\n3 v0a1Z\n', [ADD])).toEqual({
      text: null,
      conflicts: [],
      foreign: false,
    })
  })

  it('leaves a version from elsewhere until told to replace it, saving the rest', () => {
    const text = 'MD7-PATCHES 1\n3 v0a0.9Z\n'
    const changes = [
      { ...ADD, saved: 'v0a0.2Z' },
      { index: 4, wire: 'v0Z' },
    ]
    expect(mergeCardPatches(text, changes)).toEqual({
      text: 'MD7-PATCHES 1\n3 v0a0.9Z\n4 v0Z\n',
      conflicts: [3],
      foreign: false,
    })
    expect(mergeCardPatches(text, changes, { replace: true }).text).toBe(
      'MD7-PATCHES 1\n3 v0a1Z\n4 v0Z\n',
    )
    // Taking a patch off is a change like any other.
    expect(mergeCardPatches(text, [{ index: 3, wire: null }]).conflicts).toEqual([3])
  })

  it.each(['', 'shopping list\n3 v0a1Z', 'MD7-PATCHES 2\n3 v0a1Z\n', '\0\0\0'])(
    'never merges into a file that isn’t its own: %j',
    (text) => {
      expect(mergeCardPatches(text, [ADD])).toEqual({ text: null, conflicts: [3], foreign: true })
      expect(mergeCardPatches(text, [ADD], { replace: true }).text).toBe('MD7-PATCHES 1\n3 v0a1Z\n')
    },
  )

  it('writes a file the MD-7 reads back, whatever lines it had', () => {
    const text = `MD7-PATCHES 1\r\n3 v0a0Z\r\n3 v0a0Z\r\n-1 v0Z\r\n999 v0Z\r\n${'x'.repeat(5000)}`
    const merged = mergeCardPatches(text, [{ ...ADD, saved: 'v0a0Z' }])
    expect(parseCardPatches(merged.text!)).toEqual({
      patches: new Map([[3, 'v0a1Z']]),
      foreign: false,
    })
  })
})
