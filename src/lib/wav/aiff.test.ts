import { describe, expect, it } from 'vitest'

import { decodeAiff, isAiff } from '@/lib/wav/aiff'
import { makeAiff } from '@/test/fixtures/aiff'

const tone = Float32Array.of(0, 0.5, -0.5, 0.25)

describe('isAiff', () => {
  it('knows AIFF and AIFF-C from WAV', () => {
    expect(isAiff(makeAiff({ samples: [tone] }))).toBe(true)
    expect(isAiff(makeAiff({ samples: [tone], compression: 'sowt' }))).toBe(true)
    expect(isAiff(new TextEncoder().encode('RIFF\0\0\0\0WAVE'))).toBe(false)
    expect(isAiff(new Uint8Array(4))).toBe(false)
  })
})

describe('decodeAiff', () => {
  it('reads 16-bit stereo and the sample rate', () => {
    const right = Float32Array.of(0.25, 0, -1, 0.75)
    const result = decodeAiff(makeAiff({ samples: [tone, right], sampleRate: 48_000 }))
    expect(result).toEqual({ status: 'ok', sampleRate: 48_000, channels: [tone, right] })
  })

  it.each([8, 12, 24, 32])('reads %i-bit big-endian PCM', (bits) => {
    const result = decodeAiff(makeAiff({ samples: [tone], bitsPerSample: bits }))
    if (result.status !== 'ok') throw new Error(result.status)
    expect([...result.channels[0]]).toEqual([...tone])
  })

  it.each(['NONE', 'twos', 'sowt'])('reads AIFF-C %s', (compression) => {
    for (const bits of [16, 24]) {
      const result = decodeAiff(makeAiff({ samples: [tone], bitsPerSample: bits, compression }))
      expect(result).toEqual({ status: 'ok', sampleRate: 44_100, channels: [tone] })
    }
  })

  it.each([
    ['fl32', 32],
    ['fl64', 64],
  ])('reads AIFF-C %s', (compression, bits) => {
    const result = decodeAiff(makeAiff({ samples: [tone], bitsPerSample: bits, compression }))
    expect(result).toEqual({ status: 'ok', sampleRate: 44_100, channels: [tone] })
  })

  it('reads non-integer-power sample rates', () => {
    for (const rate of [8_000, 22_050, 44_100, 96_000, 192_000]) {
      expect(decodeAiff(makeAiff({ samples: [tone], sampleRate: rate }))).toMatchObject({
        sampleRate: rate,
      })
    }
  })

  it('skips the SSND offset and unknown odd-sized chunks', () => {
    const result = decodeAiff(makeAiff({ samples: [tone], ssndOffset: 6, oddChunk: true }))
    expect(result).toEqual({ status: 'ok', sampleRate: 44_100, channels: [tone] })
  })

  it('keeps the frames a truncated file still has', () => {
    const bytes = makeAiff({ samples: [tone] })
    const result = decodeAiff(bytes.subarray(0, bytes.length - 3))
    if (result.status !== 'ok') throw new Error(result.status)
    expect([...result.channels[0]]).toEqual([0, 0.5])
  })

  it('reads no more frames than COMM claims', () => {
    const result = decodeAiff(makeAiff({ samples: [tone], claimedFrames: 1 }))
    if (result.status !== 'ok') throw new Error(result.status)
    expect(result.channels[0]).toHaveLength(1)
  })

  it('reports compressed audio as unsupported', () => {
    expect(decodeAiff(makeAiff({ samples: [tone], compression: 'ulaw' }))).toEqual({
      status: 'unsupported',
    })
  })

  it('reports files it cannot read as invalid', () => {
    expect(decodeAiff(new TextEncoder().encode('RIFF\0\0\0\0WAVE'))).toEqual({ status: 'invalid' })
    const noComm = new TextEncoder().encode('FORM\0\0\0\u0004AIFF')
    expect(decodeAiff(noComm)).toEqual({ status: 'invalid' })
    expect(decodeAiff(makeAiff({ samples: [] }))).toEqual({ status: 'invalid' })
    expect(decodeAiff(makeAiff({ samples: [tone], bitsPerSample: 0 }))).toEqual({
      status: 'invalid',
    })
  })

  it('survives sizes and offsets that point outside the file', () => {
    const bytes = makeAiff({ samples: [tone] })
    const view = new DataView(bytes.buffer)
    // `SSND` starts after the 12-byte form and the 26-byte `COMM`.
    view.setUint32(46, 0xffff_fff0)
    expect(decodeAiff(bytes)).toMatchObject({ status: 'ok', channels: [new Float32Array(0)] })
    view.setUint32(42, 0xffff_ffff)
    expect(decodeAiff(bytes)).toMatchObject({ status: 'ok', channels: [new Float32Array(0)] })
    for (let length = 0; length < bytes.length; length++) {
      expect(() => decodeAiff(bytes.subarray(0, length))).not.toThrow()
    }
  })
})
