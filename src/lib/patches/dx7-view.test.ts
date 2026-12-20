import { describe, expect, it } from 'vitest'

import { dx7FactoryVoice } from './dx7'
import {
  DX7_LFO_WAVES,
  dx7BreakPointNote,
  dx7EnvelopePath,
  dx7Frequency,
  dx7Panel,
  dx7EnvelopeAt,
  dx7EnvelopePoints,
  dx7LfoPath,
} from './dx7-view'

describe('dx7Frequency', () => {
  it('plays coarse 0 as a ratio of a half, and fine as a percentage on top', () => {
    expect(dx7Frequency('ratio', 0, 0)).toEqual({ mode: 'ratio', ratio: 0.5 })
    expect(dx7Frequency('ratio', 2, 75)).toEqual({ mode: 'ratio', ratio: 3.5 })
  })

  it('takes the decade of a fixed frequency from coarse’s low two bits', () => {
    expect(dx7Frequency('fixed', 0, 0)).toEqual({ mode: 'fixed', hz: 1 })
    expect(dx7Frequency('fixed', 2, 0)).toEqual({ mode: 'fixed', hz: 100 })
    expect(dx7Frequency('fixed', 6, 0)).toEqual({ mode: 'fixed', hz: 100 })
  })
})

describe('dx7BreakPointNote', () => {
  it('names the break point as Yamaha does', () => {
    expect(dx7BreakPointNote(0)).toBe('A-1')
    expect(dx7BreakPointNote(39)).toBe('C3')
    expect(dx7BreakPointNote(99)).toBe('C8')
  })
})

describe('dx7Panel', () => {
  it('lays out BRASS 1 (patch 128)', () => {
    const panel = dx7Panel(dx7FactoryVoice(128))
    expect(panel).toMatchObject({ algorithm: 22, feedback: 7 })
    expect(panel.operators.map((op) => [op.id, op.role])).toEqual([
      [1, 'carrier'],
      [2, 'modulator'],
      [3, 'carrier'],
      [4, 'carrier'],
      [5, 'carrier'],
      [6, 'modulator'],
    ])
    expect(panel.operators[0]).toMatchObject({
      output: 98,
      frequency: { mode: 'ratio', ratio: 0.5 },
    })
    expect(panel.lfo).toMatchObject({ wave: 'sine', speed: 37 })
  })

  it('reads every DX7 factory voice', () => {
    for (let index = 128; index < 256; index++) {
      const panel = dx7Panel(dx7FactoryVoice(index))
      expect(panel.operators, `patch ${index}`).toHaveLength(6)
      expect(panel.operators.every((op) => Math.abs(op.detune) <= 7)).toBe(true)
    }
  })
})

describe('dx7EnvelopePath', () => {
  it('starts at the release level and steps through the four points', () => {
    const path = dx7EnvelopePath({ rates: [99, 99, 99, 99], levels: [99, 99, 99, 0] })
    expect(path).toBe('M 8 156 L 28 20 L 118 20 L 208 20 L 298 156')
  })

  it('draws the pitch envelope about its centre line', () => {
    const path = dx7EnvelopePath({ rates: [99, 99, 99, 99], levels: [50, 99, 0, 50] }, true)
    expect(path).toBe('M 8 88 L 28 88 L 118 20 L 208 156 L 298 88')
  })
})

describe('dx7EnvelopePoints and dx7EnvelopeAt', () => {
  const envelope = { rates: [99, 60, 30, 0], levels: [99, 70, 50, 0] } as const

  it.each([false, true])('reads back each corner it draws (pitch: %s)', (pitch) => {
    dx7EnvelopePoints(envelope, pitch).forEach(({ x, y }, point) => {
      expect(dx7EnvelopeAt(point, x, y, pitch)).toEqual({
        rate: envelope.rates[point],
        level: envelope.levels[point],
      })
    })
  })

  it('keeps a corner dragged far outside the drawing within 0 to 99', () => {
    expect(dx7EnvelopeAt(0, -1000, -1000)).toEqual({ rate: 99, level: 99 })
    expect(dx7EnvelopeAt(3, 1000, 1000, true)).toEqual({ rate: 0, level: 0 })
  })
})

describe('dx7LfoPath', () => {
  const heights = (path: string) => path.match(/[ML] \S+ \S+/g)?.map((p) => Number(p.split(' ')[2]))

  it('draws one turn at speed 0 and six at 99, inside the box', () => {
    const rises = (speed: number) =>
      (heights(dx7LfoPath('square', speed)) ?? []).filter((y, i, all) => i > 0 && y < all[i - 1])
        .length
    // The last point starts the next turn.
    expect(rises(0)).toBe(1)
    expect(rises(99)).toBe(6)
  })

  it('draws every wave between the top and the bottom', () => {
    for (const wave of DX7_LFO_WAVES) {
      const ys = heights(dx7LfoPath(wave, 60)) ?? []
      expect(ys).toHaveLength(201)
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(12)
      expect(Math.max(...ys)).toBeLessThanOrEqual(88)
    }
  })
})
