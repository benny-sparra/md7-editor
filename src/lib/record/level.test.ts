import { describe, expect, it } from 'vitest'

import { isClipped, METER_FLOOR_DB, meterLevels } from './level'

const flat = (level: number) => new Float32Array(8).fill(level)

describe('meterLevels', () => {
  it('reads each channel’s peak in dBFS', () => {
    const [left, right] = meterLevels([], [flat(0.5), flat(-1)], 0.02)
    expect(left).toBeCloseTo(-6.02, 2)
    expect(right).toBe(0)
  })

  it('stays between the floor and full scale', () => {
    expect(meterLevels([], [flat(0), flat(0.00001), flat(1.5)], 0.02)).toEqual([
      METER_FLOOR_DB,
      METER_FLOOR_DB,
      0,
    ])
  })

  it('rises at once and falls slowly', () => {
    const fallen = meterLevels([-6], [flat(0)], 0.1)
    expect(fallen[0]).toBeCloseTo(-9)
    expect(meterLevels(fallen, [flat(1)], 0.1)).toEqual([0])
    expect(meterLevels([-6], [flat(0)], 10)).toEqual([METER_FLOOR_DB])
  })
})

describe('isClipped', () => {
  it('is true at full scale on either side, in any channel', () => {
    expect(isClipped([flat(0.98), flat(0.98)])).toBe(false)
    expect(isClipped([flat(0), flat(-1)])).toBe(true)
    // The largest 16-bit sample is a little under 1.
    expect(isClipped([flat(32_767 / 32_768)])).toBe(true)
  })
})
