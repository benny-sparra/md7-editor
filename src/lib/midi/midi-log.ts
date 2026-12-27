/**
 * The monitor's log of recent messages, held outside React state so a stream of messages (SysEx
 * transfers, the screen mirror) re-renders nothing but an open log dialog, which reads it with
 * `useSyncExternalStore`.
 */
import type { MidiEvent } from '@/lib/midi/parse'

/** Enough for about a minute of the sequencer, so a saved capture (`capture.ts`) is useful. */
export const LOG_CAPACITY = 5000

export interface MidiLogEntry {
  /** Increases by one per message, for stable list keys. */
  id: number
  event: MidiEvent
}

export type MidiLogStore = ReturnType<typeof createMidiLog>

export function createMidiLog() {
  let kept: MidiLogEntry[] = []
  let nextId = 0
  // The copy `entries` hands out, made only when someone reads after a change.
  let snapshot: MidiLogEntry[] | null = null
  const listeners = new Set<() => void>()
  const changed = () => {
    snapshot = null
    for (const listener of listeners) listener()
  }
  return {
    append(event: MidiEvent): void {
      kept.push({ id: nextId++, event })
      if (kept.length > LOG_CAPACITY) kept.shift()
      changed()
    },
    clear(): void {
      kept = []
      nextId = 0
      changed()
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** The most recent messages, oldest first, at most `LOG_CAPACITY`. The same array until one changes. */
    entries: (): MidiLogEntry[] => (snapshot ??= kept.slice()),
  }
}
