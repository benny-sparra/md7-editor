import { describe, expect, it } from 'vitest'

import { cardFileName, editedName } from '@/lib/device/card-file-name'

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
