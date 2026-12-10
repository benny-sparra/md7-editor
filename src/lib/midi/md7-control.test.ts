import { describe, expect, it } from 'vitest'

import { md7FilterTypeValue, md7PatchSelect, md7SoundChange } from './md7-control'

const bytes = (messages: Uint8Array[]) => messages.map((message) => [...message])

describe('md7PatchSelect', () => {
  it.each([
    [0, 0, 0],
    [127, 0, 127],
    [128, 1, 0],
    [135, 1, 7],
    [256, 2, 0],
    [359, 2, 103],
  ])('sends patch %i as bank %i, program %i', (patch, bank, program) => {
    expect(bytes(md7PatchSelect(patch, 1))).toEqual([
      [0xb0, 0, bank],
      [0xc0, program],
    ])
  })

  it('uses the channel', () => {
    expect(bytes(md7PatchSelect(1, 16))).toEqual([
      [0xbf, 0, 0],
      [0xcf, 1],
    ])
  })

  it('sends nothing for a patch the MD-7 has no number for', () => {
    for (const patch of [-1, 360, 1.5, Number.NaN]) expect(md7PatchSelect(patch, 1)).toEqual([])
  })
})

describe('md7SoundChange', () => {
  it('sends the control’s CC', () => {
    expect([...md7SoundChange('cutoff', 30, 1)]).toEqual([0xb0, 74, 30])
    expect([...md7SoundChange('release', 5, 3)]).toEqual([0xb2, 72, 5])
  })

  it('keeps the value in a data byte', () => {
    expect(md7SoundChange('mod', 200, 1)[2]).toBe(127)
    expect(md7SoundChange('mod', -4, 1)[2]).toBe(0)
  })

  it('puts each filter type inside its quarter of the range', () => {
    expect([0, 1, 2, 3].map(md7FilterTypeValue)).toEqual([16, 48, 80, 112])
  })
})
