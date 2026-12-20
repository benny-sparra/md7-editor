import { describe, expect, it } from 'vitest'

import {
  PATCHES_MAX_BYTES,
  cardPatchChanges,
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
