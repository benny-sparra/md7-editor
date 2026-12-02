import { describe, expect, it } from 'vitest'

import { frameLines, platterSpeeds, viewAt } from '@/lib/md7-wireframe'

const width = 176
const height = 80

describe('md7 wireframe', () => {
  it('keeps every line in the box through the sway and however far it is dragged', () => {
    const bounds = { maxX: -Infinity, maxY: -Infinity, minX: Infinity, minY: Infinity }
    for (let seconds = 0; seconds < 24; seconds += 0.5) {
      for (const drag of [
        { pitch: 0, yaw: 0 },
        { pitch: -5, yaw: -5 },
        { pitch: 5, yaw: 5 },
        { pitch: 5, yaw: -5 },
      ]) {
        for (const [x1, y1, x2, y2] of frameLines(viewAt(seconds, drag), width, height, [0, 0])) {
          bounds.minX = Math.min(bounds.minX, x1, x2)
          bounds.maxX = Math.max(bounds.maxX, x1, x2)
          bounds.minY = Math.min(bounds.minY, y1, y2)
          bounds.maxY = Math.max(bounds.maxY, y1, y2)
        }
      }
    }
    expect(bounds.minX).toBeGreaterThanOrEqual(0)
    expect(bounds.maxX).toBeLessThanOrEqual(width)
    expect(bounds.minY).toBeGreaterThanOrEqual(0)
    expect(bounds.maxY).toBeLessThanOrEqual(height)
  })

  it('turns the two platters at different speeds', () => {
    expect(Math.abs(platterSpeeds[0])).not.toBe(Math.abs(platterSpeeds[1]))
    const marks = (angles: number[]) =>
      frameLines(viewAt(0), width, height, angles).filter((line) => line[5])
    const [left, right] = marks([0, 0])
    const [leftTurned, rightStill] = marks([1, 0])
    expect(leftTurned).not.toEqual(left)
    expect(rightStill).toEqual(right)
  })
})
