import { describe, expect, it } from 'vitest'

import { md7Playable } from '@/lib/wav/md7-compat'
import { readWavInfo } from '@/lib/wav/read'
import { WAV_VARIANTS } from '@/lib/wav/test-variants'
import { encodeMd7Wav, isCanonicalMd7Wav } from '@/lib/wav/write'
import { makeWav, md7Wav } from '@/test/fixtures/wav'

const sine = (frames: number, amplitude = 0.5) =>
  Float32Array.from({ length: frames }, (_, index) => amplitude * Math.sin(index / 10))

const samples = (bytes: Uint8Array) => Array.from(new Int16Array(bytes.slice(44).buffer))

describe('encodeMd7Wav', () => {
  it.each([
    ['mono at 48 kHz', [sine(480)], 48_000],
    ['stereo at 44.1 kHz', [sine(441), sine(441, 0.25)], 44_100],
  ] as const)('round-trips %s through readWavInfo', (_, channels, sampleRate) => {
    const bytes = encodeMd7Wav(channels, sampleRate)
    const result = readWavInfo(bytes)
    expect(result).toEqual({
      status: 'ok',
      info: {
        formatTag: 1,
        extensible: false,
        bitsPerSample: 16,
        channels: channels.length,
        sampleRate,
        frames: channels[0].length,
        dataOffset: 44,
        dataBytes: channels[0].length * channels.length * 2,
        fmtBeforeData: true,
      },
    })
    if (result.status !== 'ok') return
    expect(md7Playable(result.info).ok).toBe(true)
    expect(isCanonicalMd7Wav(bytes)).toBe(true)
  })

  it('writes the same bytes as the canonical fixture', () => {
    const fixture = md7Wav(4, 2)
    const view = new DataView(fixture.buffer)
    const channels = [new Float32Array(4), new Float32Array(4)]
    for (let frame = 0; frame < 4; frame++) {
      for (let channel = 0; channel < 2; channel++) {
        channels[channel][frame] = view.getInt16(44 + (frame * 2 + channel) * 2, true) / 32_767
      }
    }
    expect(encodeMd7Wav(channels, 48_000, { dither: false })).toEqual(fixture)
  })

  it('interleaves stereo frames', () => {
    const bytes = encodeMd7Wav([Float32Array.of(1, 0), Float32Array.of(-1, 0.5)], 48_000, {
      dither: false,
    })
    expect(samples(bytes)).toEqual([32_767, -32_767, 0, 16_384])
  })

  it('clips samples past full scale', () => {
    const bytes = encodeMd7Wav([Float32Array.of(2, -2, 1.5, -1.5)], 48_000)
    expect(samples(bytes)).toEqual([32_767, -32_768, 32_767, -32_768])
  })

  it('dithers with triangular noise of at most one LSB', () => {
    const quiet = new Float32Array(2000).fill(0.1 / 32_767)
    const values = samples(encodeMd7Wav([quiet], 48_000))
    expect(new Set(values)).toEqual(new Set([-1, 0, 1]))
    expect(samples(encodeMd7Wav([quiet], 48_000, { dither: false }))).toEqual(
      Array.from({ length: 2000 }, () => 0),
    )
  })

  it('uses the given random source', () => {
    let calls = 0
    const random = () => (calls++ % 2 === 0 ? 0.9 : 0)
    expect(samples(encodeMd7Wav([Float32Array.of(0, 0)], 48_000, { random }))).toEqual([1, 1])
  })

  it('writes an empty file for no frames', () => {
    const bytes = encodeMd7Wav([new Float32Array(0)], 48_000)
    expect(bytes.length).toBe(44)
    expect(readWavInfo(bytes)).toMatchObject({ status: 'ok', info: { frames: 0 } })
  })

  it('rejects channel counts, lengths and rates the MD-7 cannot use', () => {
    expect(() => encodeMd7Wav([], 48_000)).toThrow(RangeError)
    expect(() => encodeMd7Wav([sine(1), sine(1), sine(1)], 48_000)).toThrow(RangeError)
    expect(() => encodeMd7Wav([sine(2), sine(3)], 48_000)).toThrow(RangeError)
    expect(() => encodeMd7Wav([sine(2)], 0)).toThrow(RangeError)
    expect(() => encodeMd7Wav([sine(2)], 44_100.5)).toThrow(RangeError)
  })
})

describe('isCanonicalMd7Wav', () => {
  it('accepts the canonical fixture at any rate', () => {
    expect(isCanonicalMd7Wav(md7Wav(480))).toBe(true)
    expect(isCanonicalMd7Wav(md7Wav(480, 2, 44_100))).toBe(true)
  })

  it.each(WAV_VARIANTS.filter(({ name }) => !/^canonical|^44\.1|^silence/.test(name)))(
    'rejects $name',
    ({ options }) => {
      expect(isCanonicalMd7Wav(makeWav(options))).toBe(false)
    },
  )

  it('rejects trailing chunks, wrong sizes and bad headers', () => {
    const base = md7Wav(16)
    const trailing = new Uint8Array(base.length + 10)
    trailing.set(base)
    new DataView(trailing.buffer).setUint32(4, trailing.length - 8, true)
    expect(isCanonicalMd7Wav(trailing)).toBe(false)

    const wrongRiff = base.slice()
    new DataView(wrongRiff.buffer).setUint32(4, 0, true)
    expect(isCanonicalMd7Wav(wrongRiff)).toBe(false)

    const wrongByteRate = base.slice()
    new DataView(wrongByteRate.buffer).setUint32(28, 1, true)
    expect(isCanonicalMd7Wav(wrongByteRate)).toBe(false)

    const wrongBlockAlign = base.slice()
    new DataView(wrongBlockAlign.buffer).setUint16(32, 4, true)
    expect(isCanonicalMd7Wav(wrongBlockAlign)).toBe(false)

    expect(isCanonicalMd7Wav(base.subarray(0, 40))).toBe(false)
    expect(isCanonicalMd7Wav(new Uint8Array(0))).toBe(false)
  })
})
