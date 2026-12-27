import { describe, expect, it, vi } from 'vitest'

import { createMidiLog, LOG_CAPACITY } from '@/lib/midi/midi-log'
import type { MidiEvent } from '@/lib/midi/parse'

const clock: MidiEvent = { type: 'other', bytes: [0xf8], timestamp: 0 }

describe('createMidiLog', () => {
  it('keeps only the most recent messages', () => {
    const log = createMidiLog()
    for (let i = 0; i < LOG_CAPACITY + 50; i++) log.append(clock)
    expect(log.entries()).toHaveLength(LOG_CAPACITY)
    expect(log.entries()[0].id).toBe(50)
    expect(log.entries().at(-1)?.id).toBe(LOG_CAPACITY + 49)
  })

  it('gives the same entries until they change, and tells subscribers when they do', () => {
    const log = createMidiLog()
    const listener = vi.fn()
    const unsubscribe = log.subscribe(listener)
    const empty = log.entries()
    expect(log.entries()).toBe(empty)
    log.append(clock)
    expect(log.entries()).toEqual([{ id: 0, event: clock }])
    expect(empty).toEqual([])
    log.clear()
    expect(log.entries()).toEqual([])
    expect(listener).toHaveBeenCalledTimes(2)
    unsubscribe()
    log.append(clock)
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
