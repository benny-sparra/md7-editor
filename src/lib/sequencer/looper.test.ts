import { describe, expect, it } from 'vitest'
import {
  decodeLooper,
  defaultLooper,
  encodeLooper,
  LOOPER_DRUM_NOTES,
  type LooperPattern,
  type LooperVoice,
} from './looper'

// prettier-ignore
const DEFAULT_BYTES = [
  0x4d, 0x37, 0x4c, 0x50, // "M7LP"
  0x01, // version
  0x78, 0x00, // 120 BPM
  0x05, 0x00, 0x04, 0x00, 0x07, 0x00, 0x04, 0x00, // steps 0-7
  0x05, 0x00, 0x04, 0x00, 0x07, 0x00, 0x04, 0x00, // steps 8-15
  // kind, note (u16), volume, pan, pitch
  0x02, 0x23, 0x00, 0x64, 0x40, 0x00,
  0x02, 0x26, 0x00, 0x64, 0x40, 0x00,
  0x02, 0x2a, 0x00, 0x64, 0x40, 0x00,
  0x02, 0x2e, 0x00, 0x64, 0x40, 0x00,
  0x02, 0x30, 0x00, 0x64, 0x40, 0x00,
  0x02, 0x2d, 0x00, 0x64, 0x40, 0x00,
  0x02, 0x27, 0x00, 0x64, 0x40, 0x00,
]

/** The default record with some bytes replaced. */
function patched(at: number, ...values: number[]) {
  const bytes = Uint8Array.from(DEFAULT_BYTES)
  bytes.set(values, at)
  return bytes
}

/** The default pattern with its first voice changed. */
function withVoice(change: Partial<LooperVoice>): LooperPattern {
  const pattern = defaultLooper()
  const [first, ...rest] = pattern.voices
  return { ...pattern, voices: [{ ...first!, ...change }, ...rest] }
}

const failure = (error: string) => ({ ok: false, error })

describe('looper record', () => {
  it('lists 21 drum notes', () => {
    expect(LOOPER_DRUM_NOTES).toHaveLength(21)
    expect(new Set(LOOPER_DRUM_NOTES).size).toBe(21)
  })

  it('encodes and decodes the default pattern', () => {
    expect(Array.from(encodeLooper(defaultLooper()))).toEqual(DEFAULT_BYTES)
    expect(decodeLooper(Uint8Array.from(DEFAULT_BYTES))).toEqual({
      ok: true,
      looper: defaultLooper(),
    })
  })

  it('round-trips WAV sources and extreme values', () => {
    const low: LooperVoice = {
      source: { kind: 'wav', slot: 258 },
      volume: 0,
      pan: 0,
      pitch: -12,
    }
    const high: LooperVoice = {
      source: { kind: 'wav', slot: 359 },
      volume: 127,
      pan: 127,
      pitch: 12,
    }
    for (const bpm of [60, 400]) {
      const pattern: LooperPattern = {
        bpm,
        steps: Array.from({ length: 16 }, (_, i) => (i % 2 ? 0x7f : 0)),
        voices: [low, high, low, high, low, high, { ...high, source: { kind: 'drum', note: 70 } }],
      }
      expect(decodeLooper(encodeLooper(pattern))).toEqual({ ok: true, looper: pattern })
    }
  })

  it('decodes a view into a larger buffer', () => {
    const buffer = Uint8Array.from([0xff, 0xff, ...DEFAULT_BYTES, 0xff])
    expect(decodeLooper(buffer.subarray(2, -1))).toEqual({ ok: true, looper: defaultLooper() })
  })
})

describe('hostile looper input', () => {
  it('rejects every truncation, including empty', () => {
    for (let length = 0; length < DEFAULT_BYTES.length; length++) {
      const bytes = Uint8Array.from(DEFAULT_BYTES.slice(0, length))
      expect(decodeLooper(bytes), `length ${length}`).toEqual(failure('bad-length'))
    }
  })

  it('rejects one byte too many', () => {
    expect(decodeLooper(Uint8Array.from([...DEFAULT_BYTES, 0]))).toEqual(failure('bad-length'))
  })

  it('rejects wrong magic in any position', () => {
    for (let i = 0; i < 4; i++) {
      expect(decodeLooper(patched(i, 0x00))).toEqual(failure('bad-magic'))
    }
  })

  it.each([0, 2, 255])('rejects version %i', (version) => {
    expect(decodeLooper(patched(4, version))).toEqual(failure('bad-version'))
  })

  it.each([
    ['BPM 59', 5, [59, 0]],
    ['BPM 401', 5, [0x91, 0x01]],
    ['step bit 7', 7, [0x80]],
    ['last step bit 7', 22, [0xff]],
    ['source kind 0', 23, [0]],
    ['source kind 3', 23, [3]],
    ['WAV slot 257', 23, [1, 0x01, 0x01]],
    ['WAV slot 360', 23, [1, 0x68, 0x01]],
    ['unlisted drum note', 24, [36, 0]],
    ['drum note with a high byte', 24, [35, 1]],
    ['volume 128', 26, [128]],
    ['pan 128', 27, [128]],
    ['pitch 13', 28, [13]],
    ['pitch -13', 28, [0xf3]],
    ['last voice pitch 127', 64, [127]],
  ])('rejects %s', (_name, at, values) => {
    expect(decodeLooper(patched(at, ...values))).toEqual(failure('bad-value'))
  })
})

describe('encodeLooper', () => {
  const base = defaultLooper()

  it.each<[string, LooperPattern]>([
    ['BPM 59', { ...base, bpm: 59 }],
    ['BPM 401', { ...base, bpm: 401 }],
    ['fractional BPM', { ...base, bpm: 120.5 }],
    ['NaN BPM', { ...base, bpm: Number.NaN }],
    ['15 steps', { ...base, steps: base.steps.slice(1) }],
    ['17 steps', { ...base, steps: [...base.steps, 0] }],
    ['step bit 7', { ...base, steps: [0x80, ...base.steps.slice(1)] }],
    ['negative step', { ...base, steps: [-1, ...base.steps.slice(1)] }],
    ['6 voices', { ...base, voices: base.voices.slice(1) }],
    ['8 voices', { ...base, voices: [...base.voices, base.voices[0]!] }],
    ['WAV slot 257', withVoice({ source: { kind: 'wav', slot: 257 } })],
    ['WAV slot 360', withVoice({ source: { kind: 'wav', slot: 360 } })],
    ['unlisted drum note', withVoice({ source: { kind: 'drum', note: 36 } })],
    ['volume 128', withVoice({ volume: 128 })],
    ['pan -1', withVoice({ pan: -1 })],
    ['pitch 13', withVoice({ pitch: 13 })],
    ['pitch -13', withVoice({ pitch: -13 })],
  ])('throws for %s', (_name, pattern) => {
    expect(() => encodeLooper(pattern)).toThrow(RangeError)
  })
})
