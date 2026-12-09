import { describe, expect, it } from 'vitest'

import { byteStreamFixtures, flatten } from '@/lib/midi/fixtures'
import {
  initialMd7MonitorState,
  KEY_BED,
  keyForNote,
  LOG_CAPACITY,
  md7MonitorReducer,
  type Md7MonitorAction,
  type Md7MonitorState,
} from '@/lib/midi/md7-state'
import { MidiParser } from '@/lib/midi/parse'

const fixture = (name: string) => {
  const found = byteStreamFixtures.find((candidate) => candidate.name === name)
  if (!found) throw new Error(name)
  return found
}

function run(bytes: number[], state: Md7MonitorState = initialMd7MonitorState) {
  const actions: Md7MonitorAction[] = new MidiParser()
    .push(bytes)
    .map((event) => ({ type: 'event', event }))
  return actions.reduce(md7MonitorReducer, state)
}

describe('md7MonitorReducer', () => {
  it('tracks held notes, velocity, channel and the note count through a chord', () => {
    const { messages } = fixture('chord')
    const held = run(flatten(messages.slice(0, 6)))
    expect(held).toMatchObject({
      heldNotes: [60, 64, 67],
      outsideNotes: [],
      lastVelocity: 80,
      channel: 1,
      noteCount: 3,
    })
    expect(held.log.map((entry) => entry.id)).toEqual([0, 1, 2, 3, 4, 5])

    const released = run(flatten(messages.slice(6)), held)
    expect(released).toMatchObject({ heldNotes: [], noteCount: 3, lastVelocity: 80 })
    expect(released.log).toHaveLength(12)
  })

  it('counts fast repeats and keeps the last velocity', () => {
    const state = run(flatten(fixture('fast repeats').messages))
    expect(state).toMatchObject({ heldNotes: [], noteCount: 3, lastVelocity: 127 })
  })

  it('follows a channel change and clears everything on panic', () => {
    const { messages } = fixture('channel change')
    const beforePanic = run(flatten(messages.slice(0, -1)))
    // The note off for 62 arrived on channel 10 and still released it; 48 is off the key bed.
    expect(beforePanic).toMatchObject({ heldNotes: [], outsideNotes: [48], channel: 10 })
    expect(run(flatten(messages))).toMatchObject({ heldNotes: [], outsideNotes: [] })
  })

  it('clears held notes on disconnect but keeps the log and counters', () => {
    const { messages } = fixture('disconnect')
    const held = run(flatten(messages.slice(0, 2)))
    expect(held.heldNotes).toEqual([65])
    const gone = md7MonitorReducer(held, { type: 'disconnected' })
    expect(gone).toMatchObject({ heldNotes: [], noteCount: 1, channel: 3 })
    expect(gone.log).toHaveLength(2)
    expect(run(flatten(messages.slice(2)), gone)).toMatchObject({ heldNotes: [], noteCount: 2 })
  })

  it('splits key-bed notes from the rest at the edges', () => {
    const state = run(
      [
        [0x90, KEY_BED.low - 1, 1],
        [0x90, KEY_BED.low, 1],
        [0x90, KEY_BED.high, 1],
        [0x90, KEY_BED.high + 1, 1],
        [0x90, KEY_BED.low, 1], // repeat without release
      ].flat(),
    )
    expect(state.heldNotes).toEqual([KEY_BED.low, KEY_BED.high])
    expect(state.outsideNotes).toEqual([KEY_BED.low - 1, KEY_BED.high + 1])
    expect(state.noteCount).toBe(5)
  })

  it('follows the octave a key plays in, and drops the key when it is let go', () => {
    // E at −1, then C-HIGH at −1 (60, which is also C at 0), then E at +2.
    const shifted = run([0x90, 52, 1, 0x90, 60, 1].flat())
    expect(shifted.heldKeys).toEqual([
      { note: 52, key: 4, octave: -1 },
      { note: 60, key: 12, octave: -1 },
    ])
    expect(shifted.outsideNotes).toEqual([52])
    const higher = run([0x80, 52, 0, 0x90, 88, 1], shifted)
    expect(higher.heldKeys).toEqual([
      { note: 60, key: 12, octave: -1 },
      { note: 88, key: 4, octave: 2 },
    ])
    expect(higher.octave).toBe(2)
    expect(run([0xb0, 123, 0], higher)).toMatchObject({ heldKeys: [], octave: 2 })
    expect(md7MonitorReducer(higher, { type: 'disconnected' })).toMatchObject({
      heldKeys: [],
      octave: 0,
    })
  })

  it('logs other messages without touching the channel', () => {
    const state = run([0xf8, 0xc4, 3])
    expect(state.channel).toBeNull()
    expect(state.log).toHaveLength(2)
  })

  it('keeps only the most recent messages in the log', () => {
    const bytes = Array.from({ length: LOG_CAPACITY + 50 }, (_, i) => [0xb0, 7, i % 128]).flat()
    const state = run(bytes)
    expect(state.log).toHaveLength(LOG_CAPACITY)
    expect(state.log[0].id).toBe(50)
    expect(state.log.at(-1)?.id).toBe(LOG_CAPACITY + 49)
  })

  it('resets to the initial state', () => {
    const state = run(flatten(fixture('chord').messages))
    expect(md7MonitorReducer(state, { type: 'reset' })).toBe(initialMd7MonitorState)
  })
})

describe('keyForNote', () => {
  it('finds the key and octave, keeping the octave in use for a C', () => {
    expect(keyForNote(61, 0)).toEqual({ note: 61, key: 1, octave: 0 })
    expect(keyForNote(72, 0)).toEqual({ note: 72, key: 12, octave: 0 })
    expect(keyForNote(72, 1)).toEqual({ note: 72, key: 0, octave: 1 })
    expect(keyForNote(73, 0)).toEqual({ note: 73, key: 1, octave: 1 })
    expect(keyForNote(48, 0)).toEqual({ note: 48, key: 0, octave: -1 })
  })

  it('reaches C two octaves down and C-HIGH two up, and nothing beyond', () => {
    expect(keyForNote(36, 0)).toEqual({ note: 36, key: 0, octave: -2 })
    expect(keyForNote(96, 0)).toEqual({ note: 96, key: 12, octave: 2 })
    expect(keyForNote(35, 0)).toBeNull()
    expect(keyForNote(97, 2)).toBeNull()
    expect(keyForNote(0, 0)).toBeNull()
    expect(keyForNote(127, 0)).toBeNull()
  })
})
