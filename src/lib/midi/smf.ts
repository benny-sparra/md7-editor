/**
 * A take played on the MD-7 as a Standard MIDI File (SMF 1.0, format 0), so it opens in a DAW
 * (docs/plan/unblocked-work.md §13).
 */
import { CC_ALL_NOTES_OFF, type MidiEvent } from '@/lib/midi/parse'
import { fileStamp } from '@/lib/midi/capture'

/** Ticks per quarter note. At the file's 120 bpm a tick is about half a millisecond. */
const SMF_TICKS_PER_QUARTER = 960
/** 120 bpm, written as the file's tempo so its ticks map back to real time. */
const MICROSECONDS_PER_QUARTER = 500_000
const TICKS_PER_MS = SMF_TICKS_PER_QUARTER / (MICROSECONDS_PER_QUARTER / 1000)
/** The largest delta time a variable-length quantity holds (four bytes). */
const MAX_DELTA = 0x0fffffff

/**
 * Whether `event` belongs in a MIDI file: channel messages, but not the firmware's CC1 velocity
 * mirror (ref 02 §4), which a DAW would play as mod wheel moves.
 */
export function isRecordable(event: MidiEvent): boolean {
  const status = event.bytes[0] ?? 0
  return status >= 0x80 && status < 0xf0 && !(event.type === 'cc' && event.mirrorOf !== undefined)
}

function variableLength(value: number): number[] {
  const bytes = [value & 0x7f]
  for (let rest = value >>> 7; rest > 0; rest >>>= 7) bytes.unshift((rest & 0x7f) | 0x80)
  return bytes
}

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0))
const uint16 = (value: number) => [(value >>> 8) & 0xff, value & 0xff]
const uint32 = (value: number) => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
]

/**
 * Writes `events` as a format 0 file at 120 bpm, the first event at time zero. Notes still held at
 * `endTime` (the same clock as the events' timestamps; the last event's by default) get a note off
 * there, so nothing hangs in the DAW. Messages the file can't use are left out (`isRecordable`).
 */
export function standardMidiFile(events: readonly MidiEvent[], endTime?: number): Uint8Array {
  const kept = events.filter(isRecordable)
  const start = kept[0]?.timestamp ?? 0
  const end = Math.max(endTime ?? 0, kept.at(-1)?.timestamp ?? 0)
  const track: number[] = []
  let lastTick = 0
  const at = (timestamp: number, bytes: readonly number[]) => {
    const tick = Math.max(lastTick, Math.round((timestamp - start) * TICKS_PER_MS))
    track.push(...variableLength(Math.min(tick - lastTick, MAX_DELTA)), ...bytes)
    lastTick = tick
  }

  at(start, [0xff, 0x51, 0x03, ...uint32(MICROSECONDS_PER_QUARTER).slice(1)])
  /** Held notes, as `[channel, note]` keyed by `channel * 128 + note`. */
  const held = new Map<number, [number, number]>()
  for (const event of kept) {
    at(event.timestamp, event.bytes)
    if (event.type === 'note-on')
      held.set(event.channel * 128 + event.note, [event.channel, event.note])
    if (event.type === 'note-off') held.delete(event.channel * 128 + event.note)
    if (event.type === 'cc' && event.controller === CC_ALL_NOTES_OFF) {
      for (const [key, [channel]] of held) if (channel === event.channel) held.delete(key)
    }
  }
  for (const [channel, note] of held.values()) at(end, [0x80 | (channel - 1), note, 0])
  at(end, [0xff, 0x2f, 0x00])

  return Uint8Array.from([
    ...ascii('MThd'),
    ...uint32(6),
    ...uint16(0), // format 0
    ...uint16(1), // one track
    ...uint16(SMF_TICKS_PER_QUARTER),
    ...ascii('MTrk'),
    ...uint32(track.length),
    ...track,
  ])
}

/** `md7-take-20261209-101500.mid`, in local time. */
export function midiFileName(savedAt: Date): string {
  return `md7-take-${fileStamp(savedAt)}.mid`
}
