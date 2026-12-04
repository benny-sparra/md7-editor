import { describe, expect, it } from 'vitest'

import { cardFileName, editedName, sampleFolder, sanitiseStem } from '@/lib/device/card-file-name'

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

describe('sanitiseStem', () => {
  it('keeps a trailing number when it cuts a long name', () => {
    expect(sanitiseStem('Funky Groove Kick 01.wav')).toBe('Funky Groove 01')
    expect(sanitiseStem('Funky Groove Kick 12.wav')).toBe('Funky Groove 12')
    expect(sanitiseStem('Break_slice_long_name_7')).toBe('Break_slice_lo_7')
  })

  it('cuts a name with no trailing number as before', () => {
    expect(sanitiseStem('Piano Grand Bright C4.wav')).toBe('Piano Grand Brig')
    expect(sanitiseStem('KICK_808.wav')).toBe('KICK_808')
  })

  it('cuts a number too long to keep like any other text', () => {
    expect(sanitiseStem('Take 1234567890123')).toBe('Take 12345678901')
  })
})

describe('cardFileName in a big batch', () => {
  it('gives a dozen long names that differ only in their number readable, distinct names', () => {
    const taken: string[] = []
    for (let n = 1; n <= 12; n++) {
      const path = cardFileName(`Funky Groove Kick ${String(n).padStart(2, '0')}`, 'samples', taken)
      taken.push(path.slice('samples/'.length))
    }
    expect(taken).toEqual(
      Array.from({ length: 12 }, (_, i) => `Funky Groove ${String(i + 1).padStart(2, '0')}.wav`),
    )
  })

  it('keeps the number when a clash still needs a suffix', () => {
    expect(cardFileName('Funky Groove Snare 01', '', ['Funky Groove 01.wav'])).toBe(
      'Funky Groov 01_2.wav',
    )
  })
})

describe('sampleFolder', () => {
  const files = (folder: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${folder}/S${i}.wav`)

  it('uses samples while it has room', () => {
    expect(sampleFolder([])).toBe('samples')
    expect(sampleFolder(files('samples', 31))).toBe('samples')
  })

  it('spills over into numbered folders once a folder holds 32 entries', () => {
    expect(sampleFolder(files('samples', 32))).toBe('samples-2')
    expect(sampleFolder([...files('samples', 32), ...files('samples-2', 32)])).toBe('samples-3')
    expect(sampleFolder([...files('samples', 32), ...files('samples-2', 5)])).toBe('samples-2')
  })

  it('counts a subfolder as one entry and ignores case', () => {
    const paths = [...files('Samples', 31), 'samples/808/a.wav', 'SAMPLES/808/b.wav']
    expect(sampleFolder(paths)).toBe('samples-2')
    expect(sampleFolder([...files('samples', 30), 'samples/808/a.wav'])).toBe('samples')
  })
})
