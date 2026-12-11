/**
 * Byte-stream fixtures: what the MD-7 firmware sends for a few performances (ref 02 §4), one
 * array per Web MIDI message, each paired with the virtual MD-7 script that produces it.
 * Recordings from the real device replace or extend these in the hardware pass.
 */
import type { Md7Script } from '@/lib/midi/midi-access'

export interface ByteStreamFixture {
  name: string
  /** Device channel when the script starts. */
  channel: number
  script: Md7Script
  /** The messages the device sends, in order, as Web MIDI delivers them. */
  messages: number[][]
}

/** C major chord on channel 1, then released in a different order. */
const chord: ByteStreamFixture = {
  name: 'chord',
  channel: 1,
  script: [
    { at: 0, press: 60, velocity: 100 },
    { at: 2, press: 64, velocity: 90 },
    { at: 4, press: 67, velocity: 80 },
    { at: 500, release: 64 },
    { at: 502, release: 60 },
    { at: 504, release: 67 },
  ],
  messages: [
    [0x90, 60, 100],
    [0xb0, 105, 100],
    [0x90, 64, 90],
    [0xb0, 105, 90],
    [0x90, 67, 80],
    [0xb0, 105, 80],
    [0x80, 64, 0],
    [0xb0, 105, 0],
    [0x80, 60, 0],
    [0xb0, 105, 0],
    [0x80, 67, 0],
    [0xb0, 105, 0],
  ],
}

/** The same key struck quickly three times, with rising velocity. */
const fastRepeats: ByteStreamFixture = {
  name: 'fast repeats',
  channel: 1,
  script: [
    { at: 0, press: 72, velocity: 40 },
    { at: 15, release: 72 },
    { at: 30, press: 72, velocity: 80 },
    { at: 45, release: 72 },
    { at: 60, press: 72, velocity: 127 },
    { at: 75, release: 72 },
  ],
  messages: [
    [0x90, 72, 40],
    [0xb0, 105, 40],
    [0x80, 72, 0],
    [0xb0, 105, 0],
    [0x90, 72, 80],
    [0xb0, 105, 80],
    [0x80, 72, 0],
    [0xb0, 105, 0],
    [0x90, 72, 127],
    [0xb0, 105, 127],
    [0x80, 72, 0],
    [0xb0, 105, 0],
  ],
}

/** A note on channel 1, a switch to channel 10 (drums) while it is held, then panic. */
const channelChange: ByteStreamFixture = {
  name: 'channel change',
  channel: 1,
  script: [
    { at: 0, press: 62, velocity: 64 },
    { at: 100, channel: 10 },
    { at: 200, release: 62 },
    { at: 300, press: 48, velocity: 110 },
    { at: 400, allNotesOff: true },
  ],
  messages: [
    [0x90, 62, 64],
    [0xb0, 105, 64],
    [0x89, 62, 0],
    [0xb9, 105, 0],
    [0x99, 48, 110],
    [0xb9, 105, 110],
    [0xb9, 123, 0],
  ],
}

/** Unplugged with a key down; nothing is sent while away, and the note off never arrives. */
const disconnect: ByteStreamFixture = {
  name: 'disconnect',
  channel: 3,
  script: [
    { at: 0, press: 65, velocity: 100 },
    { at: 50, disconnect: true },
    { at: 60, release: 65 },
    { at: 70, press: 66 },
    { at: 200, reconnect: true },
    { at: 250, press: 69, velocity: 70 },
    { at: 300, release: 69 },
  ],
  messages: [
    [0x92, 65, 100],
    [0xb2, 105, 100],
    [0x92, 69, 70],
    [0xb2, 105, 70],
    [0x82, 69, 0],
    [0xb2, 105, 0],
  ],
}

export const byteStreamFixtures: readonly ByteStreamFixture[] = [
  chord,
  fastRepeats,
  channelChange,
  disconnect,
]

/** Concatenates a fixture's messages into one stream, as a raw capture would hold them. */
export const flatten = (messages: number[][]): number[] => messages.flat()
