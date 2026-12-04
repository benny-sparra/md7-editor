import { describe, expect, it } from 'vitest'

import { cardFileName, editedName, sliceName } from '@/lib/device/card-file-name'

describe('editedName', () => {
  it('adds -edit to the stem', () => {
    expect(editedName('KICK_808.wav')).toBe('KICK_808-edit')
  })

  it('shortens the stem so -edit fits in the characters the device shows', () => {
    expect(editedName('DRUM_LOOP_FUNKY_GROOVE.wav')).toBe('DRUM_LOOP_F-edit')
    expect(cardFileName(editedName('DRUM_LOOP_FUNKY_GROOVE'), 'loops', [])).toBe(
      'loops/DRUM_LOOP_F-edit.wav',
    )
  })
})

describe('sliceName', () => {
  it('numbers pieces from 01 by key order', () => {
    expect(sliceName('BREAK_96.wav', 0)).toBe('BREAK_96-01')
    expect(sliceName('BREAK_96', 12)).toBe('BREAK_96-13')
  })

  it('keeps the number inside the characters the device shows', () => {
    const names = Array.from({ length: 13 }, (_, index) =>
      sliceName('A very long drum break name', index),
    )
    expect(names[0]).toBe('A very long d-01')
    for (const name of names) expect(`${name}.wav`.length).toBeLessThanOrEqual(20)
    expect(new Set(names).size).toBe(13)
  })
})
