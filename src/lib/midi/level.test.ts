import { describe, expect, it } from 'vitest'

import { fallLevel, litSlots, raiseLevel } from './level'
import { MidiParser, type MidiEvent } from './parse'

const events = (...bytes: number[]): MidiEvent[] => new MidiParser().push(bytes)
const raise = (level: number, ...bytes: number[]) => events(...bytes).reduce(raiseLevel, level)

describe('MIDI traffic level', () => {
  it('jumps to a note’s velocity, keeping a louder level', () => {
    expect(raise(0, 0x90, 60, 127)).toBe(1)
    expect(litSlots(raise(0, 0x90, 60, 64), 12)).toBe(7)
    expect(litSlots(raise(0, 0x90, 60, 1), 12)).toBe(1)
    expect(raise(0.9, 0x90, 60, 20)).toBe(0.9)
  })

  it('ignores releases, the CC1 velocity mirror and clock', () => {
    // Note off, then its mirror; clock and active sensing.
    expect(raise(0, 0x80, 60, 0, 0xb0, 1, 0, 0xf8, 0xfe)).toBe(0)
    expect(raise(0, 0x90, 60, 64, 0xb0, 1, 64)).toBe(64 / 127)
  })

  it('builds with the rate of other messages, up to full', () => {
    const one = raise(0, 0xb0, 74, 10)
    expect(one).toBeGreaterThan(0)
    expect(raise(one, 0xe0, 0, 64)).toBeGreaterThan(one)
    expect(raise(0.99, 0xb0, 74, 10)).toBe(1)
  })

  it('falls back to rest', () => {
    expect(fallLevel(1, 100)).toBeLessThan(1)
    expect(fallLevel(1, 100)).toBeGreaterThan(0)
    expect(fallLevel(1, 2000)).toBe(0)
    expect(fallLevel(0.5, -5)).toBe(0.5)
    expect(litSlots(0, 12)).toBe(0)
  })
})
