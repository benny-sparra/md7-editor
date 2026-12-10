/**
 * What the app sends to the MD-7. Everything goes out through `sendMidi`, so the header's meter
 * can show it as it leaves.
 */
import type { MidiAccess } from './midi-access'
import { MidiParser, type MidiEvent } from './parse'

const listeners = new Set<(event: MidiEvent) => void>()
const parser = new MidiParser()

/** Sends one complete message to an output, then tells the listeners. */
export function sendMidi(midi: MidiAccess, outputId: string, bytes: Uint8Array): void {
  midi.send(outputId, bytes)
  for (const event of parser.push(bytes, performance.now())) {
    for (const listener of listeners) listener(event)
  }
}

/** Calls `listener` with each message sent. Returns the unsubscribe. */
export function subscribeSentMidi(listener: (event: MidiEvent) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
