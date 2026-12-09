import { describe, expect, it } from 'vitest'

import { MidiParser } from '@/lib/midi/parse'
import { isRecordable, midiFileName, standardMidiFile } from '@/lib/midi/smf'

/** Parses `[timestamp, ...bytes]` messages as the monitor would. */
function events(...messages: number[][]) {
  const parser = new MidiParser()
  return messages.flatMap(([timestamp, ...bytes]) => parser.push(bytes, timestamp))
}

const HEADER = [
  [0x4d, 0x54, 0x68, 0x64], // MThd
  [0, 0, 0, 6],
  [0, 0], // format 0
  [0, 1], // one track
  [0x03, 0xc0], // 960 ticks per quarter
].flat()
const TEMPO = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20]
const END = [0xff, 0x2f, 0x00]

/** The track's events, after checking the header and the track chunk's length. */
function trackOf(file: Uint8Array): number[] {
  const bytes = [...file]
  expect(bytes.slice(0, 14)).toEqual(HEADER)
  expect(bytes.slice(14, 18)).toEqual([0x4d, 0x54, 0x72, 0x6b]) // MTrk
  const length = new DataView(file.buffer).getUint32(18)
  expect(bytes.length).toBe(22 + length)
  return bytes.slice(22)
}

describe('standardMidiFile', () => {
  it('writes notes at 120 bpm from the first event, leaving out the CC1 velocity mirrors', () => {
    const file = standardMidiFile(
      events([1000, 0x90, 60, 100], [1000, 0xb0, 1, 100], [1500, 0x80, 60, 0], [1500, 0xb0, 1, 0]),
    )
    // 500 ms is a quarter note: 960 ticks, 0x87 0x40 as a variable-length quantity.
    expect(trackOf(file)).toEqual(
      [TEMPO, [0x00, 0x90, 60, 100], [0x87, 0x40, 0x80, 60, 0], [0x00, END].flat()].flat(),
    )
  })

  it('keeps other channel messages and leaves out system ones', () => {
    const file = standardMidiFile(
      events([0, 0xf8], [0, 0xc2, 5], [0, 0xb0, 74, 30], [0, 0xf0, 0x7e, 0xf7], [0, 0xe0, 0, 64]),
    )
    expect(trackOf(file)).toEqual(
      [
        TEMPO,
        [0x00, 0xc2, 5],
        [0x00, 0xb0, 74, 30],
        [0x00, 0xe0, 0, 64],
        [0x00, END].flat(),
      ].flat(),
    )
  })

  it('ends notes still held when the take stops', () => {
    const file = standardMidiFile(
      events([0, 0x91, 62, 90], [100, 0x90, 60, 80], [120, 0x90, 60, 0]),
      250,
    )
    // 250 ms is 480 ticks (0x83 0x60); the velocity-0 note on already ended C4.
    expect(trackOf(file)).toEqual(
      [
        TEMPO,
        [0x00, 0x91, 62, 90],
        [0x81, 0x40, 0x90, 60, 80],
        [0x26, 0x90, 60, 0],
        [0x81, 0x7a, 0x81, 62, 0],
        [0x00, END].flat(),
      ].flat(),
    )
  })

  it('takes CC123 as ending every held note on its channel', () => {
    const file = standardMidiFile(events([0, 0x90, 60, 100], [0, 0x91, 61, 100], [0, 0xb0, 123, 0]))
    expect(trackOf(file)).toEqual(
      [
        TEMPO,
        [0x00, 0x90, 60, 100],
        [0x00, 0x91, 61, 100],
        [0x00, 0xb0, 123, 0],
        [0x00, 0x81, 61, 0],
        [0x00, END].flat(),
      ].flat(),
    )
  })

  it('caps a gap at the longest delta time a file can hold', () => {
    const track = trackOf(standardMidiFile(events([0, 0xc0, 1], [200_000_000, 0xc0, 2])))
    expect(track.slice(10, 16)).toEqual([0xff, 0xff, 0xff, 0x7f, 0xc0, 2])
  })

  it('writes an empty take as a tempo and an end', () => {
    expect(trackOf(standardMidiFile([]))).toEqual([TEMPO, 0x00, END].flat())
  })
})

describe('isRecordable', () => {
  it('keeps channel messages but not the velocity mirror or system messages', () => {
    const [noteOn, mirror, modWheel, clock] = events(
      [0, 0x90, 60, 100],
      [0, 0xb0, 1, 100],
      [0, 0xb0, 1, 64],
      [0, 0xf8],
    )
    expect([noteOn, mirror, modWheel, clock].map(isRecordable)).toEqual([true, false, true, false])
  })
})

describe('midiFileName', () => {
  it('names the take after the local time it was saved', () => {
    expect(midiFileName(new Date(2026, 11, 9, 10, 15, 0))).toBe('md7-take-20261209-101500.mid')
  })
})
