import { describe, expect, it } from 'vitest'
import { decodeDx7, dx7FactoryVoice, dx7FromHex, dx7ToHex, encodeDx7 } from './dx7'
import { FACTORY_PATCHES } from './factory'
import { DX7_SOURCES } from './factory-sources'
import { fromHex } from './hex'

describe('DX7 voices', () => {
  it('has a voice for every DX7 factory patch, named as the firmware names it', () => {
    expect(DX7_SOURCES).toHaveLength(128)
    DX7_SOURCES.forEach((hex, i) => {
      expect(hex).toMatch(/^[0-9a-f]{312}$/)
      const name = dx7FactoryVoice(128 + i)
        .name.replace(/\s+/g, ' ')
        .trim()
      expect(`DX7 ${name}`).toBe(FACTORY_PATCHES[128 + i].name)
    })
  })

  it('decodes BRASS 1 (patch 128)', () => {
    const voice = dx7FactoryVoice(128)
    expect(voice.name).toBe('BRASS   1 ')
    expect(voice.algorithm).toBe(22)
    expect(voice.feedback).toBe(7)
    expect(voice.operators).toHaveLength(6)
    // Operator 1 is stored last; its ratio, level and envelope.
    expect(voice.operators[0]).toMatchObject({ mode: 'ratio', coarse: 0, outputLevel: 98 })
    expect(voice.operators[5].envelope).toEqual({
      rates: [49, 99, 28, 68],
      levels: [98, 98, 91, 0],
    })
    // Sine: the firmware's LFO osc is `w0` (AMY SINE) at 37 / 6 Hz.
    expect(voice.lfo).toMatchObject({ speed: 37, wave: 4 })
    expect(voice.transpose).toBe(24)
  })

  it('writes every factory voice back to the same bytes', () => {
    for (const hex of DX7_SOURCES) {
      const bytes = fromHex(hex)
      expect(encodeDx7(decodeDx7(bytes))).toEqual(bytes)
    }
  })

  it('saves a voice as hex and reads every factory voice back', () => {
    for (const hex of DX7_SOURCES) {
      expect(dx7ToHex(dx7FromHex(hex)!)).toBe(hex)
    }
    const edited = { ...dx7FactoryVoice(128), algorithm: 32, feedback: 0 }
    expect(dx7FromHex(dx7ToHex(edited))).toEqual(edited)
  })

  it('reads nothing from saved text that isn’t a voice', () => {
    const hex = DX7_SOURCES[0]
    const withByte = (at: number, byte: string) =>
      hex.slice(0, at * 2) + byte + hex.slice(at * 2 + 2)
    expect(dx7FromHex('')).toBeNull()
    expect(dx7FromHex(hex.slice(2))).toBeNull()
    expect(dx7FromHex(`${hex}00`)).toBeNull()
    expect(dx7FromHex('zz'.repeat(156))).toBeNull()
    expect(dx7FromHex(withByte(0, '-1'))).toBeNull()
    // An envelope rate past 99, and an algorithm past the 32nd (stored from 0).
    expect(dx7FromHex(withByte(0, '64'))).toBeNull()
    expect(dx7FromHex(withByte(134, '20'))).toBeNull()
    expect(dx7FromHex('ff'.repeat(156))).toBeNull()
  })

  it('rejects the wrong length and patches outside the bank', () => {
    expect(() => decodeDx7(new Uint8Array(155))).toThrow(RangeError)
    expect(() => dx7FactoryVoice(127)).toThrow(RangeError)
    expect(() => dx7FactoryVoice(256)).toThrow(RangeError)
  })
})
