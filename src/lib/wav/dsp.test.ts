import { describe, expect, it } from 'vitest'

import {
  dbToLinear,
  floatToInt16,
  mixToMono,
  normalisePeak,
  peak,
  soundBounds,
  tpdfNoise,
  trimSilence,
} from '@/lib/wav/dsp'

describe('tpdfNoise', () => {
  it('is the difference of two uniform values', () => {
    const values = [0.75, 0.25]
    expect(tpdfNoise(() => values.shift() as number)).toBe(0.5)
  })

  it('has a triangular distribution in (-1, 1) centred on 0', () => {
    const noise = Array.from({ length: 20_000 }, () => tpdfNoise(Math.random))
    expect(Math.min(...noise)).toBeGreaterThan(-1)
    expect(Math.max(...noise)).toBeLessThan(1)
    const mean = noise.reduce((sum, value) => sum + value, 0) / noise.length
    expect(Math.abs(mean)).toBeLessThan(0.02)
    // A triangular distribution on (-1, 1) has variance 1/6; a uniform one would have 1/3.
    const variance = noise.reduce((sum, value) => sum + value * value, 0) / noise.length
    expect(variance).toBeCloseTo(1 / 6, 1)
    const nearCentre = noise.filter((value) => Math.abs(value) < 0.5).length / noise.length
    expect(nearCentre).toBeCloseTo(0.75, 1)
  })
})

describe('floatToInt16', () => {
  it('scales full scale to the 16-bit range', () => {
    expect(floatToInt16(0)).toBe(0)
    expect(floatToInt16(1)).toBe(32_767)
    expect(floatToInt16(-1)).toBe(-32_767)
    expect(floatToInt16(0.5)).toBe(16_384)
  })

  it('adds the noise before rounding', () => {
    expect(floatToInt16(0, 0.6)).toBe(1)
    expect(floatToInt16(0, -0.6)).toBe(-1)
    expect(floatToInt16(0, 0.4)).toBe(0)
  })

  it('clips', () => {
    expect(floatToInt16(1, 0.9)).toBe(32_767)
    expect(floatToInt16(-1, -1.5)).toBe(-32_768)
    expect(floatToInt16(10)).toBe(32_767)
    expect(floatToInt16(-10)).toBe(-32_768)
  })
})

describe('mixToMono', () => {
  it('averages channels', () => {
    expect(mixToMono([Float32Array.of(1, 0.5), Float32Array.of(0, -0.5)])).toEqual(
      Float32Array.of(0.5, 0),
    )
    expect(
      mixToMono([Float32Array.of(0.3), Float32Array.of(0.3), Float32Array.of(0.6)])[0],
    ).toBeCloseTo(0.4)
  })

  it('returns a mono channel as it is', () => {
    const mono = Float32Array.of(0.1, 0.2)
    expect(mixToMono([mono])).toBe(mono)
  })
})

describe('peak and normalisePeak', () => {
  it('finds the loudest sample across channels', () => {
    expect(peak([Float32Array.of(0.1, -0.2), Float32Array.of(0.4, -0.6)])).toBeCloseTo(0.6)
    expect(peak([new Float32Array(3)])).toBe(0)
  })

  it('scales every channel by one gain', () => {
    const [left, right] = normalisePeak([Float32Array.of(0.25, -0.1), Float32Array.of(-0.5, 0.2)])
    expect(Array.from(left)).toEqual([0.5, expect.closeTo(-0.2)])
    expect(Array.from(right)).toEqual([-1, expect.closeTo(0.4)])
  })

  it('normalises to a target level', () => {
    const [channel] = normalisePeak([Float32Array.of(0.1, -0.2)], dbToLinear(-6))
    expect(peak([channel])).toBeCloseTo(0.501, 3)
  })

  it('leaves silence alone', () => {
    const silence = new Float32Array(4)
    expect(normalisePeak([silence])[0]).toBe(silence)
  })
})

describe('dbToLinear', () => {
  it('converts dBFS to amplitude', () => {
    expect(dbToLinear(0)).toBe(1)
    expect(dbToLinear(-20)).toBeCloseTo(0.1)
    expect(dbToLinear(-60)).toBeCloseTo(0.001)
  })
})

describe('silence detection', () => {
  const left = Float32Array.of(0, 0.0001, 0.2, 0, -0.3, 0, 0)
  const right = Float32Array.of(0, 0, 0, 0, 0, 0.05, 0)

  it('finds the frames with sound on any channel', () => {
    expect(soundBounds([left], 0.001)).toEqual({ start: 2, end: 5 })
    expect(soundBounds([left, right], 0.001)).toEqual({ start: 2, end: 6 })
    expect(soundBounds([left], 0)).toEqual({ start: 1, end: 5 })
  })

  it('reports all silence as an empty range', () => {
    expect(soundBounds([new Float32Array(5)], 0.001)).toEqual({ start: 0, end: 0 })
    expect(soundBounds([new Float32Array(0)], 0.001)).toEqual({ start: 0, end: 0 })
  })

  it('trims every channel to the same range', () => {
    expect(trimSilence([left, right], 0.001)).toEqual([
      Float32Array.of(0.2, 0, -0.3, 0),
      Float32Array.of(0, 0, 0, 0.05),
    ])
    expect(trimSilence([new Float32Array(3)], 0.001)).toEqual([new Float32Array(0)])
  })
})
