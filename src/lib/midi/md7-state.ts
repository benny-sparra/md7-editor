/**
 * The MIDI monitor's view of an MD-7: which keys are down, the last velocity, the channel it
 * sends on and a log of recent messages. A pure reducer, so a hook can drive it with
 * `useReducer`.
 */
import { CC_ALL_NOTES_OFF, type MidiEvent } from '@/lib/midi/parse'

/** The 13-key bed plays C4..C5 at octave 0 (ref 02 §6, `kn<note>`: 60 = C4, 72 = C5). */
export const KEY_BED = { low: 60, high: 72 } as const
/** The left disc's five octave detents in Free Play (ref 05 §2.3). */
const OCTAVES = { low: -2, high: 2 } as const

/** A key on the bed, and the octave it played in: note = 60 + key + 12·octave (ref 05 §2.3). */
export interface HeldKey {
  note: number
  /** 0 (C) to 12 (C-HIGH). */
  key: number
  /** −2..+2. */
  octave: number
}
/** Enough for about a minute of the sequencer, so a saved capture (`capture.ts`) is useful. */
export const LOG_CAPACITY = 5000

interface MidiLogEntry {
  /** Increases by one per message, for stable list keys. */
  id: number
  event: MidiEvent
}

export interface Md7MonitorState {
  /** Held notes on the key bed (60–72), ascending. */
  heldNotes: number[]
  /** Held notes outside the key bed (octave shift, sequencer, looper), ascending. */
  outsideNotes: number[]
  /** Held notes the key bed can play at some octave (36–96), as keys, in the order pressed. */
  heldKeys: HeldKey[]
  /** The octave of the last key-bed note: the disc itself sends nothing over MIDI. */
  octave: number
  lastVelocity: number | null
  /** 1..16, from the most recent channel message; `null` until one arrives. */
  channel: number | null
  /** The most recent messages, oldest first, at most `LOG_CAPACITY`. */
  log: MidiLogEntry[]
  /** Note ons received since the last reset. */
  noteCount: number
  nextLogId: number
}

export type Md7MonitorAction =
  | { type: 'event'; event: MidiEvent }
  /** The input went away: nothing can still be held, and a note off will never come. */
  | { type: 'disconnected' }
  | { type: 'reset' }

export const initialMd7MonitorState: Md7MonitorState = {
  heldNotes: [],
  outsideNotes: [],
  heldKeys: [],
  octave: 0,
  lastVelocity: null,
  channel: null,
  log: [],
  noteCount: 0,
  nextLogId: 0,
}

const onKeyBed = (note: number) => note >= KEY_BED.low && note <= KEY_BED.high

function withNote(notes: number[], note: number): number[] {
  return notes.includes(note) ? notes : [...notes, note].sort((a, b) => a - b)
}

/**
 * Which key played `note`, and at which octave. C-HIGH at one octave plays the same note as C at
 * the next, so a C keeps `octave`, the octave in use, when it can. `null` when no key can play it.
 */
export function keyForNote(note: number, octave: number): HeldKey | null {
  const offset = note - KEY_BED.low
  const inUse = offset - 12 * octave
  if (inUse >= 0 && inUse <= 12) return { note, key: inUse, octave }
  const shifted = Math.min(OCTAVES.high, Math.floor(offset / 12))
  const key = offset - 12 * shifted
  return shifted >= OCTAVES.low && key <= 12 ? { note, key, octave: shifted } : null
}

function withoutNote(notes: number[], note: number): number[] {
  return notes.includes(note) ? notes.filter((held) => held !== note) : notes
}

export function md7MonitorReducer(
  state: Md7MonitorState,
  action: Md7MonitorAction,
): Md7MonitorState {
  switch (action.type) {
    case 'reset':
      return initialMd7MonitorState
    case 'disconnected':
      // The device may come back from a reboot, which puts the octave back to 0.
      return { ...state, heldNotes: [], outsideNotes: [], heldKeys: [], octave: 0 }
    case 'event':
      return applyEvent(state, action.event)
  }
}

function applyEvent(state: Md7MonitorState, event: MidiEvent): Md7MonitorState {
  const log = [...state.log, { id: state.nextLogId, event }]
  if (log.length > LOG_CAPACITY) log.splice(0, log.length - LOG_CAPACITY)
  const next: Md7MonitorState = { ...state, log, nextLogId: state.nextLogId + 1 }
  if (event.type === 'other') return next
  next.channel = event.channel

  switch (event.type) {
    case 'note-on': {
      next.noteCount = state.noteCount + 1
      next.lastVelocity = event.velocity
      if (onKeyBed(event.note)) next.heldNotes = withNote(state.heldNotes, event.note)
      else next.outsideNotes = withNote(state.outsideNotes, event.note)
      const held = keyForNote(event.note, state.octave)
      if (held) {
        next.octave = held.octave
        next.heldKeys = [...state.heldKeys.filter((key) => key.note !== event.note), held]
      }
      break
    }
    case 'note-off':
      // Held notes are tracked by note number alone: if the channel changes while a key is
      // down, the note off arrives on the new channel.
      next.heldNotes = withoutNote(state.heldNotes, event.note)
      next.outsideNotes = withoutNote(state.outsideNotes, event.note)
      if (state.heldKeys.some((key) => key.note === event.note))
        next.heldKeys = state.heldKeys.filter((key) => key.note !== event.note)
      break
    case 'cc':
      if (event.controller === CC_ALL_NOTES_OFF) {
        next.heldNotes = []
        next.outsideNotes = []
        next.heldKeys = []
      }
      break
  }
  return next
}
