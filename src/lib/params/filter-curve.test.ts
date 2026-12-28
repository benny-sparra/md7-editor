import { describe, expect, it } from 'vitest'

import { filterCurvePath, filterGainDb } from './filter-curve'

const [LP12, LP24, BP, HP] = [0, 1, 2, 3]
const FLAT = Math.SQRT1_2

describe('filterGainDb', () => {
  it('passes the lows and falls 12 or 24 dB an octave above a low pass', () => {
    for (const [type, slope] of [
      [LP12, -12],
      [LP24, -24],
    ]) {
      expect(filterGainDb(type, 0.01, FLAT)).toBeCloseTo(0, 1)
      expect(filterGainDb(type, 32, FLAT) - filterGainDb(type, 16, FLAT)).toBeCloseTo(slope, 0)
    }
  })

  it('passes the highs of a high pass, and only the middle of a band pass', () => {
    expect(filterGainDb(HP, 100, FLAT)).toBeCloseTo(0, 1)
    expect(filterGainDb(HP, 0.01, FLAT)).toBeLessThan(-70)
    expect(filterGainDb(BP, 1, 4)).toBeCloseTo(0, 5)
    expect(filterGainDb(BP, 0.1, 4)).toBeLessThan(-20)
    expect(filterGainDb(BP, 10, 4)).toBeLessThan(-20)
  })

  it('peaks at the cutoff as resonance rises', () => {
    expect(filterGainDb(LP12, 1, 10)).toBeCloseTo(20, 5)
  })
})

describe('filterCurvePath', () => {
  const heights = (path: string) => [...path.matchAll(/[ML] \S+ (\S+)/g)].map(([, y]) => Number(y))

  it('stays drawable and under the top edge at every extreme', () => {
    for (const type of [LP12, LP24, BP, HP]) {
      for (const cutoff of [0, 127]) {
        for (const resonance of [0, 127]) {
          const ys = heights(filterCurvePath(type, cutoff, resonance))
          expect(ys).toHaveLength(101)
          expect(ys.every((y) => Number.isFinite(y) && y > 0)).toBe(true)
        }
      }
    }
  })

  it('moves the slope with the cutoff', () => {
    const middle = (cutoff: number) => heights(filterCurvePath(LP24, cutoff, 0))[50]
    expect(middle(0)).toBeGreaterThan(middle(127))
  })
})
