import { describe, expect, it } from 'vitest'

import { musicFromName } from './name-music'

/** How long `bars` bars of 4/4 last. */
const bars = (count: number, bpm: number) => (count * 4 * 60) / bpm

describe('tempo from a name', () => {
  it.each([
    ['Loop_120_Am', 120],
    ['Designer Beat 02d 120', 120],
    ['100 Choppy Break', 100],
    ['128 - Retro - Synth', 128],
    ['Juno 106 pad 120', 120],
  ])('takes the number in %s when the loop lasts whole bars', (name, bpm) => {
    expect(musicFromName(name, bars(2, bpm)).bpm).toBe(bpm)
    expect(musicFromName(name, bars(2, bpm) + 0.3).bpm).toBeUndefined()
    expect(musicFromName(name, null).bpm).toBeUndefined()
  })

  it.each([
    ['Club Beat 130', bars(4, 120)],
    ['Take 061', bars(1, 61)],
    ['TB303 line', bars(1, 303)],
    ['CR-78 pattern', bars(1, 78)],
    ['Juno 106 pad', bars(1, 106)],
    ['Loop 100 120', bars(2, 120)],
    ['Loop 12', bars(1, 12)],
    ['Loop 1200', bars(1, 1200)],
    ['Loop 120', 0],
  ])('takes no tempo from %s', (name, seconds) => {
    expect(musicFromName(name, seconds).bpm).toBeUndefined()
  })

  it.each([
    ['Loop 174bpm', 174],
    ['Loop 93.5 BPM', 93.5],
    ['BPM_90_break', 90],
    ['loop-120-bpm-02', 120],
    ['Loop 240bpm', 240],
  ])('takes %s at its word, whatever the length', (name, bpm) => {
    expect(musicFromName(name, 3.21).bpm).toBe(bpm)
    expect(musicFromName(name, null).bpm).toBe(bpm)
  })

  it.each(['Loop 999bpm', 'Loop 10bpm', 'Loop 90bpm 120bpm', 'bpm'])(
    'takes no tempo from %s',
    (name) => {
      expect(musicFromName(name, 4).bpm).toBeUndefined()
    },
  )
})

describe('key from a name', () => {
  it.each([
    ['Loop_120_Am', 9, true],
    ['Bass F#min', 6, true],
    ['Bass F♯ minor', 6, true],
    ['pad_cmaj', 0, false],
    ['Pad D major', 2, false],
    ['Keys EbMaj 90', 3, false],
    ['Stab-Bbm-01', 10, true],
    ['Lead Cb', 11, undefined],
    ['Lead B#', 0, undefined],
    ['Bass (G#)', 8, undefined],
    ['Am Loop Am', 9, true],
  ])('reads %s', (name, tonic, minor) => {
    expect(musicFromName(name, null).key).toEqual({
      tonic,
      ...(minor === undefined ? {} : { minor }),
    })
  })

  it.each([
    'Take A',
    'Kick C2',
    'I am loop',
    'AM radio',
    'Amen break',
    'Bass Dm7',
    'Loop Am to Em',
    'a minor thing',
    'Flam',
    'Tom A m',
    'ab crunch',
    '',
  ])('takes no key from "%s"', (name) => {
    expect(musicFromName(name, null).key).toBeUndefined()
  })
})
