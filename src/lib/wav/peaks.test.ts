import { describe, expect, it } from 'vitest'

import { channelPeaks, computePeaks } from '@/lib/wav/peaks'
import { readWavInfo } from '@/lib/wav/read'
import { WAV_VARIANTS } from '@/lib/wav/test-variants'
import type { WavInfo } from '@/lib/wav/types'
import { encodeMd7Wav } from '@/lib/wav/write'
import { makeWav } from '@/test/fixtures/wav'

const read = (bytes: Uint8Array): WavInfo => {
  const result = readWavInfo(bytes)
  if (result.status !== 'ok') throw new Error('unreadable')
  return result.info
}

describe('computePeaks', () => {
  it('reports min and max per bucket across channels', () => {
    const left = Float32Array.of(0.5, -0.25, 0, 0, 1, 0.75)
    const right = Float32Array.of(0, 0, -0.5, 0.25, 0, 0)
    const bytes = encodeMd7Wav([left, right], 48_000, { dither: false })
    const peaks = computePeaks(bytes, read(bytes), 3)
    expect(Array.from(peaks.min)).toEqual([expect.closeTo(-0.25, 3), expect.closeTo(-0.5, 3), 0])
    expect(Array.from(peaks.max)).toEqual([
      expect.closeTo(0.5, 3),
      expect.closeTo(0.25, 3),
      1 - 1 / 32_768,
    ])
  })

  it('handles more buckets than frames', () => {
    const bytes = encodeMd7Wav([Float32Array.of(0.5, -0.5)], 48_000, { dither: false })
    const peaks = computePeaks(bytes, read(bytes), 4)
    expect(Array.from(peaks.max)).toEqual([0, expect.closeTo(0.5, 3), 0, expect.closeTo(-0.5, 3)])
  })

  it.each(
    WAV_VARIANTS.filter(
      ({ options }) => !options.emptyData && !options.frames && options.frequency !== 0,
    ),
  )('draws a sine of amplitude 0.5 from $name', ({ options }) => {
    const bytes = makeWav(options)
    const peaks = computePeaks(bytes, read(bytes), 4)
    for (let bucket = 0; bucket < 4; bucket++) {
      expect(peaks.max[bucket]).toBeCloseTo(0.5, 1)
      expect(peaks.min[bucket]).toBeCloseTo(-0.5, 1)
    }
  })

  it('leaves out frames past the end of a cut-short file', () => {
    const bytes = makeWav({ frames: 400 })
    const info = read(bytes)
    const peaks = computePeaks(bytes.subarray(0, info.dataOffset + 200 * 2), info, 4)
    expect(peaks.max[0]).toBeCloseTo(0.5, 1)
    expect(peaks.max[1]).toBeCloseTo(0.5, 1)
    expect(Array.from(peaks.max.subarray(2))).toEqual([0, 0])
    expect(Array.from(peaks.min.subarray(2))).toEqual([0, 0])
  })

  it('returns zeros for empty data, no buckets and unreadable formats', () => {
    const empty = makeWav({ emptyData: true })
    expect(computePeaks(empty, read(empty), 2)).toEqual({
      min: new Float32Array(2),
      max: new Float32Array(2),
    })
    const bytes = makeWav()
    expect(computePeaks(bytes, read(bytes), 0).max.length).toBe(0)
    expect(computePeaks(bytes, { ...read(bytes), formatTag: 2 }, 2).max).toEqual(
      new Float32Array(2),
    )
    expect(computePeaks(bytes, { ...read(bytes), bitsPerSample: 12 }, 2).max).toEqual(
      new Float32Array(2),
    )
  })
})

describe('channelPeaks', () => {
  it('takes the lowest and highest sample per bucket across channels', () => {
    const left = Float32Array.from([0.1, -0.5, 0.2, 0.9])
    const right = Float32Array.from([0.3, 0, -0.8, 0.1])
    const peaks = channelPeaks([left, right], 2)
    expect(Array.from(peaks.min)).toEqual([-0.5, -0.8].map(Math.fround))
    expect(Array.from(peaks.max)).toEqual([0.3, 0.9].map(Math.fround))
  })

  it('leaves buckets with no frames at 0', () => {
    const peaks = channelPeaks([Float32Array.from([0.5])], 3)
    expect(Array.from(peaks.max)).toEqual([0, 0, 0.5])
    expect(channelPeaks([], 2).min).toEqual(new Float32Array(2))
  })
})
