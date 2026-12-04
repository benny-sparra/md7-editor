import { describe, expect, it } from 'vitest'

import {
  cardFileName,
  editedName,
  sampleFolder,
  sanitiseStem,
  sliceFolder,
  sliceName,
} from '@/lib/device/card-file-name'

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
  it('keeps a loop’s own trailing number, so two loops’ pieces stay told apart', () => {
    expect(sliceName('Funky Groove Loop 01', 0)).toBe('Funky Groo 01-01')
    expect(sliceName('Funky Groove Loop 02', 0)).toBe('Funky Groo 02-01')
    expect(cardFileName(sliceName('Funky Groove Loop 01', 12), 'samples', [])).toBe(
      'samples/Funky Groo 01-13.wav',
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

describe('sliceFolder', () => {
  const files = (folder: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${folder}/S${i}.wav`)

  it('puts a loop’s pieces in a folder of their own under samples', () => {
    expect(sliceFolder('BREAK_96.wav', [], 13)).toBe('samples/BREAK_96')
  })

  it('moves to the next numbered folder once samples holds 32 entries', () => {
    expect(sliceFolder('BREAK_96', files('samples', 32), 13)).toBe('samples-2/BREAK_96')
    expect(sliceFolder('BREAK_96', [...files('samples', 32), ...files('samples-2', 32)], 13)).toBe(
      'samples-3/BREAK_96',
    )
  })

  it('reuses the loop’s folder while the pieces fit, even when samples is full', () => {
    const full = [...files('samples', 31), ...files('samples/BREAK_96', 13)]
    expect(sliceFolder('BREAK_96', full, 13)).toBe('samples/BREAK_96')
    const crowded = [...files('samples', 31), ...files('samples/break_96', 26)]
    expect(sliceFolder('BREAK_96', crowded, 13)).toBe('samples-2/BREAK_96')
  })
})
