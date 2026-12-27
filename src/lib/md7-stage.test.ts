import { describe, expect, it } from 'vitest'

import { padAt, place, stageAt, stageBody, stagePads } from './md7-stage'
import type { Vec2 } from './md7-wireframe'

const middle = (points: readonly Vec2[]) =>
  [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length)

/** The sizes the welcome is drawn at: a full-width page, a tablet and a phone. */
const SIZES = [
  [1118, 380],
  [736, 380],
  [341, 256],
] as const
/** The middle of the sway and both ends of it. */
const MOMENTS = [0, 10.07, 30.2]

describe('the welcome’s MD-7', () => {
  it.each(SIZES)('finds every pad under its own middle at %i by %i', (width, height) => {
    for (const seconds of MOMENTS) {
      const stage = stageAt(seconds, width, height)
      stagePads.forEach(({ outline, top }, key) => {
        const [x, y] = middle(place(stage, outline, top))
        expect(padAt(stage, x, y)).toBe(key)
      })
    }
  })

  it('finds no pad off the device', () => {
    expect(padAt(stageAt(0, 1118, 380), 4, 4)).toBeNull()
  })

  it.each(SIZES)('keeps the whole case in the drawing at %i by %i', (width, height) => {
    for (const seconds of MOMENTS) {
      const stage = stageAt(seconds, width, height)
      for (const level of [0, -70]) {
        for (const [x, y] of place(stage, stageBody, level)) {
          expect(x).toBeGreaterThanOrEqual(0)
          expect(x).toBeLessThanOrEqual(width)
          expect(y).toBeGreaterThanOrEqual(0)
          expect(y).toBeLessThanOrEqual(height)
        }
      }
    }
  })
})
