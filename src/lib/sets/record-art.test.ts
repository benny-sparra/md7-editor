import { describe, expect, it } from 'vitest'

import { setKitKey } from '@/lib/card/model'
import { emptyLoadInfo } from '@/lib/card/parse'
import type { SlotRecord } from '@/lib/card/types'
import {
  groovePath,
  RECORD_GROOVES,
  RECORD_POINTS,
  RECORD_RADIUS,
  recordLevels,
  recordSamples,
} from './record-art'

const FIRST = 258

/** A Set with `count` samples from the first slot up, those at `pads` on C4 and up. */
function filled(count: number, pads: number[] = []) {
  const slots = Array.from({ length: count }, (_, index): SlotRecord => ({
    slot: FIRST + index,
    file: `/Kit/${FIRST + index}.WAV`,
    start: 0,
    end: 0,
    sample_rate_hz: 44100,
    channels: 1,
    frames: 4410,
    duration_ms: 100,
    pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
  }))
  const info = pads.reduce((now, slot, key) => setKitKey(now, key, FIRST + slot), {
    ...emptyLoadInfo(),
    slots,
  })
  const files = Object.fromEntries(
    slots.map(({ slot }) => [`/kit/${slot}.wav`, `s${slot - FIRST}`]),
  )
  return { info, files }
}

describe('recordSamples', () => {
  it('has none for an empty set', () => {
    expect(recordSamples(filled(0))).toEqual([])
  })

  it('has every sample of a small set, in slot order', () => {
    expect(recordSamples(filled(3, [2]))).toEqual(['s0', 's1', 's2'])
  })

  it('keeps the pads and spreads the rest of a full set', () => {
    const pads = [90, 91, 92, 93]
    const samples = recordSamples(filled(102, pads))
    expect(samples).toHaveLength(RECORD_GROOVES)
    expect(samples).toEqual(expect.arrayContaining(pads.map((slot) => `s${slot}`)))
    expect(new Set(samples).size).toBe(RECORD_GROOVES)
  })

  it('has a groove for a slot whose file the set has no sample for', () => {
    expect(recordSamples({ ...filled(1), files: {} })).toEqual([null])
  })

  it('finds no sample for a file named like something every object has', () => {
    const { info } = filled(1)
    const slots = info.slots.map((slot) => ({ ...slot, file: 'constructor' }))
    expect(recordSamples({ info: { ...info, slots }, files: {} })).toEqual([null])
  })
})

describe('recordLevels', () => {
  it('measures from the loudest point, whichever way it swings', () => {
    const peaks = { min: new Float32Array([-0.5, 0]), max: new Float32Array([0.1, 0.25]) }
    expect(recordLevels(peaks)).toEqual([1, 0.5])
  })

  it('is flat for silence and for values that aren’t numbers', () => {
    const silent = { min: new Float32Array(2), max: new Float32Array(2) }
    expect(recordLevels(silent)).toEqual([0, 0])
    const broken = { min: new Float32Array([NaN, 0]), max: new Float32Array([0, Infinity]) }
    expect(recordLevels(broken)).toEqual([0, 0])
  })
})

describe('groovePath', () => {
  it.each([1, 9, RECORD_GROOVES])('keeps %i loud grooves on the record and apart', (count) => {
    const loud = Array<number>(RECORD_POINTS).fill(1)
    let edge = RECORD_RADIUS
    for (let index = 0; index < count; index++) {
      const radii = [...groovePath(loud, index, count).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(
        ([, x, y]) => Math.hypot(Number(x), Number(y)),
      )
      expect(Math.max(...radii)).toBeLessThan(edge + 0.02)
      edge = Math.min(...radii)
    }
    expect(edge).toBeGreaterThan(15)
  })

  it('draws a line for a groove with nothing read yet', () => {
    expect(groovePath(null, 0, 1)).toMatch(/^M-?[\d.]+ /)
    expect(groovePath(null, 0, 1)).not.toContain('NaN')
  })
})
