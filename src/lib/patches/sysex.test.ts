import { describe, expect, it } from 'vitest'
import { dx7FactoryVoice, type Dx7Voice } from './dx7'
import { junoFactoryPatch } from './juno'
import {
  DX7_FACTORY_BANKS,
  type SysexError,
  decodeDx7BankSysex,
  decodeDx7VoiceSysex,
  decodeJunoSysex,
  dx7Checksum,
  dx7FactoryBank,
  encodeDx7BankSysex,
  encodeDx7VoiceSysex,
  encodeJunoSysex,
  packDx7Voice,
  unpackDx7Voice,
} from './sysex'

const JUNO_PATCHES = Array.from({ length: 128 }, (_, i) => junoFactoryPatch(i))
const DX7_VOICES = Array.from({ length: 128 }, (_, i) => dx7FactoryVoice(128 + i))

/** Matches a thrown `SysexError` with this code. */
const sysexError = (code: SysexError['code']) =>
  expect.objectContaining({ name: 'SysexError', code })

const sum = (bytes: ArrayLike<number>) => Array.from(bytes).reduce((a, b) => a + b, 0)

describe('Juno-106 patch dump', () => {
  it('writes A11 Brass Set 1 byte for byte', () => {
    expect(Array.from(encodeJunoSysex(JUNO_PATCHES[0]))).toEqual([
      0xf0, 0x41, 0x30, 0x00, 0x00, 0x14, 0x31, 0x00, 0x66, 0x00, 0x23, 0x0d, 0x3a, 0x00, 0x56,
      0x6c, 0x03, 0x31, 0x2d, 0x20, 0x00, 0x51, 0x11, 0xf7,
    ])
  })

  it('puts the channel in byte 3 and the patch number in byte 4', () => {
    const bytes = encodeJunoSysex(JUNO_PATCHES[77], { channel: 5, patchNumber: 77 })
    expect(Array.from(bytes.subarray(0, 5))).toEqual([0xf0, 0x41, 0x30, 0x05, 77])
  })

  it('round-trips every factory patch', () => {
    JUNO_PATCHES.forEach((patch, i) => {
      const bytes = encodeJunoSysex(patch, { channel: i % 16, patchNumber: i })
      expect(bytes).toHaveLength(24)
      expect(decodeJunoSysex(bytes)).toEqual({ patch, channel: i % 16, patchNumber: i })
    })
  })

  it('rejects what a Juno-106 could not carry or did not send', () => {
    const patch = JUNO_PATCHES[0]
    expect(() => encodeJunoSysex(patch, { channel: 16 })).toThrow(sysexError('out-of-range'))
    expect(() => encodeJunoSysex(patch, { patchNumber: 128 })).toThrow(sysexError('out-of-range'))
    expect(() => encodeJunoSysex({ ...patch, vcfFreq: 128 })).toThrow(sysexError('out-of-range'))
    expect(() => encodeJunoSysex({ ...patch, envAttack: 1.5 })).toThrow(sysexError('out-of-range'))

    const good = encodeJunoSysex(patch)
    expect(() => decodeJunoSysex(good.subarray(0, 23))).toThrow(sysexError('length'))
    expect(() =>
      decodeJunoSysex(Uint8Array.of(...good.subarray(0, 2), 0x31, ...good.subarray(3))),
    ).toThrow(sysexError('header'))
    const noRange = Uint8Array.from(good)
    noRange[5 + 16] = 0x10 // saw only, no DCO range bit
    expect(() => decodeJunoSysex(noRange)).toThrow(sysexError('out-of-range'))
  })
})

describe('DX7 checksum', () => {
  it('is the 7-bit two’s complement of the sum', () => {
    expect(dx7Checksum([])).toBe(0)
    expect(dx7Checksum([1])).toBe(0x7f)
    expect(dx7Checksum([0x7f, 0x01])).toBe(0)
    expect(dx7Checksum([0x40, 0x41])).toBe(0x7f)
  })
})

describe('DX7 single voice (VCED)', () => {
  it('frames 155 data bytes and a checksum', () => {
    const bytes = encodeDx7VoiceSysex(DX7_VOICES[0], 3)
    expect(bytes).toHaveLength(163)
    expect(Array.from(bytes.subarray(0, 6))).toEqual([0xf0, 0x43, 0x03, 0x00, 0x01, 0x1b])
    expect(bytes[162]).toBe(0xf7)
    expect(sum(bytes.subarray(6, 162)) % 128).toBe(0)
    // BRASS 1's name sits at the end of the data, VCED 145–154.
    expect(String.fromCharCode(...bytes.subarray(6 + 145, 6 + 155))).toBe('BRASS   1 ')
  })

  it('round-trips every factory voice', () => {
    DX7_VOICES.forEach((voice, i) => {
      expect(decodeDx7VoiceSysex(encodeDx7VoiceSysex(voice, i % 16))).toEqual({
        voice,
        channel: i % 16,
      })
    })
  })

  it('rejects a bad checksum, header or length', () => {
    const good = encodeDx7VoiceSysex(DX7_VOICES[0])
    const corrupt = Uint8Array.from(good)
    corrupt[20] ^= 1
    expect(() => decodeDx7VoiceSysex(corrupt)).toThrow(sysexError('checksum'))
    const bank = Uint8Array.from(good)
    bank[3] = 0x09
    expect(() => decodeDx7VoiceSysex(bank)).toThrow(sysexError('header'))
    expect(() => decodeDx7VoiceSysex(good.subarray(1))).toThrow(sysexError('length'))
  })

  it('rejects parameters the data sheet does not allow', () => {
    const voice = DX7_VOICES[0]
    const withOp1 = (change: Partial<Dx7Voice['operators'][number]>): Dx7Voice => ({
      ...voice,
      operators: [{ ...voice.operators[0], ...change }, ...voice.operators.slice(1)],
    })
    expect(() => encodeDx7VoiceSysex(voice, 16)).toThrow(sysexError('out-of-range'))
    expect(() => encodeDx7VoiceSysex({ ...voice, algorithm: 0 })).toThrow(
      sysexError('out-of-range'),
    )
    expect(() => encodeDx7VoiceSysex({ ...voice, algorithm: 33 })).toThrow(
      sysexError('out-of-range'),
    )
    expect(() => encodeDx7VoiceSysex(withOp1({ coarse: 32 }))).toThrow(sysexError('out-of-range'))
    expect(() => encodeDx7VoiceSysex(withOp1({ detune: 15 }))).toThrow(sysexError('out-of-range'))
    expect(() => encodeDx7VoiceSysex(withOp1({ outputLevel: 256 + 50 }))).toThrow(
      sysexError('out-of-range'),
    )
    expect(() => encodeDx7VoiceSysex({ ...voice, transpose: 49 })).toThrow(
      sysexError('out-of-range'),
    )
  })
})

describe('DX7 packed voice (VMEM)', () => {
  // Distinct values in every shared byte, so a field in the wrong bits shows.
  const base = DX7_VOICES[0]
  const voice: Dx7Voice = {
    ...base,
    name: 'TEST VOICE',
    operators: [
      {
        ...base.operators[0],
        levelScaling: { ...base.operators[0].levelScaling, leftCurve: 3, rightCurve: 0 },
        rateScaling: 7,
        detune: 14,
        ampModSensitivity: 3,
        velocitySensitivity: 7,
        mode: 'ratio',
        coarse: 31,
      },
      ...base.operators.slice(1, 5),
      {
        envelope: { rates: [1, 2, 3, 4], levels: [5, 6, 7, 8] },
        levelScaling: {
          breakPoint: 39,
          leftDepth: 10,
          rightDepth: 20,
          leftCurve: 2,
          rightCurve: 3,
        },
        rateScaling: 5,
        ampModSensitivity: 2,
        velocitySensitivity: 6,
        outputLevel: 90,
        mode: 'fixed',
        coarse: 17,
        fine: 42,
        detune: 9,
      },
    ],
    pitchEnvelope: { rates: [60, 61, 62, 63], levels: [50, 51, 52, 53] },
    algorithm: 22,
    feedback: 6,
    oscillatorSync: true,
    lfo: {
      speed: 35,
      delay: 0,
      pitchModDepth: 1,
      ampModDepth: 2,
      sync: true,
      wave: 4,
      pitchModSensitivity: 3,
    },
    transpose: 24,
  }
  const packed = packDx7Voice(voice)
  const at = (from: number, to: number) => Array.from(packed.subarray(from, to + 1))

  it('is 128 bytes', () => expect(packed).toHaveLength(128))

  it('stores operator 6 first, in bytes 0–16', () => {
    expect(at(0, 7)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]) // EG rates, levels
    expect(at(8, 10)).toEqual([39, 10, 20]) // break point, left and right depth
    expect(packed[11]).toBe(0b0000_1110) // right curve 3 in bits 2–3, left curve 2 in 0–1
    expect(packed[12]).toBe(0b100_1101) // detune 9 in bits 3–6, rate scaling 5 in 0–2
    expect(packed[13]).toBe(0b001_1010) // velocity sensitivity 6 in bits 2–4, AMS 2 in 0–1
    expect(packed[14]).toBe(90) // output level
    expect(packed[15]).toBe(0b010_0011) // coarse 17 in bits 1–5, fixed mode in bit 0
    expect(packed[16]).toBe(42) // fine
  })

  it('stores operator 1 last, in bytes 85–101', () => {
    expect(packed[85 + 11]).toBe(0b0000_0011) // right curve 0, left curve 3
    expect(packed[85 + 12]).toBe(0b111_0111) // detune 14, rate scaling 7
    expect(packed[85 + 13]).toBe(0b001_1111) // velocity sensitivity 7, AMS 3
    expect(packed[85 + 15]).toBe(0b011_1110) // coarse 31, ratio mode
  })

  it('stores the voice-wide parameters in bytes 102–127', () => {
    expect(at(102, 109)).toEqual([60, 61, 62, 63, 50, 51, 52, 53]) // pitch EG
    expect(packed[110]).toBe(21) // algorithm 22, stored 0-based
    expect(packed[111]).toBe(0b000_1110) // key sync in bit 3, feedback 6 in 0–2
    expect(at(112, 115)).toEqual([35, 0, 1, 2]) // LFO speed, delay, pitch and amp mod depth
    expect(packed[116]).toBe(0b011_1001) // PMS 3 in bits 4–6, wave 4 in 1–3, sync in bit 0
    expect(packed[117]).toBe(24) // transpose
    expect(String.fromCharCode(...packed.subarray(118))).toBe('TEST VOICE')
  })

  it('unpacks to the same voice', () => {
    expect(unpackDx7Voice(packed)).toEqual(voice)
  })

  it('ignores the unused high bits when unpacking', () => {
    const junk = Uint8Array.from(packed)
    junk[11] |= 0x70
    junk[13] |= 0x60
    junk[15] |= 0x40
    junk[110] |= 0x60
    junk[111] |= 0x70
    expect(unpackDx7Voice(junk)).toEqual(voice)
    expect(() => unpackDx7Voice(packed.subarray(1))).toThrow(sysexError('length'))
  })
})

describe('DX7 32-voice bank', () => {
  it('splits the factory voices into four banks of 32, in patch order', () => {
    const banks = Array.from({ length: DX7_FACTORY_BANKS }, (_, i) => dx7FactoryBank(i + 1))
    expect(banks.map((bank) => bank.length)).toEqual([32, 32, 32, 32])
    expect(banks.flat()).toEqual(DX7_VOICES)
    expect(banks[3][31]).toEqual(dx7FactoryVoice(255))
    expect(() => dx7FactoryBank(0)).toThrow(RangeError)
    expect(() => dx7FactoryBank(5)).toThrow(RangeError)
  })

  it('frames 4096 packed bytes and a checksum', () => {
    const bytes = encodeDx7BankSysex(dx7FactoryBank(1), 15)
    expect(bytes).toHaveLength(4104)
    expect(Array.from(bytes.subarray(0, 6))).toEqual([0xf0, 0x43, 0x0f, 0x09, 0x20, 0x00])
    expect(bytes[4103]).toBe(0xf7)
    expect(sum(bytes.subarray(6, 4103)) % 128).toBe(0)
    // Voice 2 starts at data byte 128.
    expect(Array.from(bytes.subarray(6 + 128, 6 + 256))).toEqual(
      Array.from(packDx7Voice(dx7FactoryVoice(129))),
    )
  })

  it('round-trips every factory bank', () => {
    for (let bank = 1; bank <= DX7_FACTORY_BANKS; bank++) {
      const voices = dx7FactoryBank(bank)
      expect(decodeDx7BankSysex(encodeDx7BankSysex(voices, bank))).toEqual({
        voices,
        channel: bank,
      })
    }
  })

  it('needs exactly 32 voices and a sound frame', () => {
    const voices = dx7FactoryBank(1)
    expect(() => encodeDx7BankSysex(voices.slice(1))).toThrow(sysexError('length'))
    const good = encodeDx7BankSysex(voices)
    const corrupt = Uint8Array.from(good)
    corrupt[4000] ^= 2
    expect(() => decodeDx7BankSysex(corrupt)).toThrow(sysexError('checksum'))
    const single = Uint8Array.from(good)
    single[3] = 0x00
    expect(() => decodeDx7BankSysex(single)).toThrow(sysexError('header'))
    expect(() => decodeDx7BankSysex(encodeDx7VoiceSysex(voices[0]))).toThrow(sysexError('length'))
  })
})
