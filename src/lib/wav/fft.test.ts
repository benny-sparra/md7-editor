import { describe, expect, it } from 'vitest'

import { fft } from '@/lib/wav/fft'

describe('fft', () => {
  it('matches a direct DFT', () => {
    const size = 64
    const input = Array.from(
      { length: size },
      (_, index) => Math.sin(index * 1.7) + (index % 5) / 7,
    )
    const re = Float64Array.from(input)
    const im = new Float64Array(size)
    fft(re, im)
    for (let bin = 0; bin < size; bin++) {
      let sumRe = 0
      let sumIm = 0
      for (let index = 0; index < size; index++) {
        const angle = (-2 * Math.PI * bin * index) / size
        sumRe += input[index] * Math.cos(angle)
        sumIm += input[index] * Math.sin(angle)
      }
      expect(re[bin]).toBeCloseTo(sumRe, 9)
      expect(im[bin]).toBeCloseTo(sumIm, 9)
    }
  })

  it('puts a pure tone in its bin', () => {
    const size = 1_024
    const re = Float64Array.from({ length: size }, (_, index) =>
      Math.cos((2 * Math.PI * 10 * index) / size),
    )
    const im = new Float64Array(size)
    fft(re, im)
    expect(re[10]).toBeCloseTo(size / 2, 6)
    expect(Math.hypot(re[11], im[11])).toBeLessThan(1e-6)
  })

  it('refuses a size that is not a power of two', () => {
    expect(() => fft(new Float64Array(6), new Float64Array(6))).toThrow(RangeError)
  })
})
