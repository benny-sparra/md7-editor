/**
 * The level of a MIDI traffic meter, from 0 (at rest) to 1 (full). A note jumps to its velocity,
 * every other message adds a little, so a fast stream of controllers or pitch bend reads higher
 * than a slow one, and the level falls away when the traffic stops.
 */
import type { MidiEvent } from './parse'

/** What one message other than a note on adds. */
const MESSAGE_BUMP = 0.08
/** The time for the level to fall to about a third. */
const FALL_MS = 250
/** Below this the meter is at rest. */
const REST = 0.04

export function raiseLevel(level: number, event: MidiEvent): number {
  if (event.type === 'note-on') return Math.max(level, event.velocity / 127)
  // A release isn't a hit, and the MD-7's velocity mirror repeats the note before it.
  if (event.type === 'note-off' || (event.type === 'cc' && event.mirrorOf !== undefined)) {
    return level
  }
  // Clock and active sensing never stop, so they would hold the meter up.
  if (event.bytes[0] >= 0xf8) return level
  return Math.min(1, level + MESSAGE_BUMP)
}

export function fallLevel(level: number, elapsedMs: number): number {
  const next = level * Math.exp(-Math.max(0, elapsedMs) / FALL_MS)
  return next < REST ? 0 : next
}

/** How many of a meter's slots a level lights: any level above rest lights at least one. */
export function litSlots(level: number, slots: number): number {
  return Math.ceil(level * slots)
}
