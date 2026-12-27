import { describe, expect, it } from 'vitest'

import {
  MAX_PIECES,
  addPoint,
  detectedPoints,
  equalPoints,
  maxEqualPieces,
  minSliceFrames,
  movePoint,
  pieceRanges,
  pointLimits,
  removePoint,
  snapEqualPoints,
  splitPoint,
} from '@/lib/wav/slice'

const GAP = 100
const onset = (frame: number, salience: number) => ({ frame, salience })

describe('pieceRanges', () => {
  it('runs each piece to the next point and the last to the end', () => {
    expect(pieceRanges([50, 200, 600], 1_000)).toEqual([
      { start: 50, end: 200 },
      { start: 200, end: 600 },
      { start: 600, end: 1_000 },
    ])
  })
})

describe('minSliceFrames', () => {
  it('is 50 ms', () => {
    expect(minSliceFrames(48_000)).toBe(2_400)
    expect(minSliceFrames(44_100)).toBe(2_205)
  })
})

describe('detectedPoints', () => {
  const onsets = Array.from({ length: 20 }, (_, index) => onset(index * 1_000, 0.3 + index / 100))

  it('keeps the most salient hits up to one per kit key, and says how many counted', () => {
    const { points, found } = detectedPoints(onsets, 100)
    expect(found).toBe(20)
    expect(points).toHaveLength(MAX_PIECES)
    // The 13 most salient are the last 13, in frame order.
    expect(points).toEqual(onsets.slice(7).map((item) => item.frame))
  })

  it('makes the whole loop one piece when nothing counts', () => {
    expect(detectedPoints([], 50)).toEqual({ points: [0], found: 0 })
    expect(detectedPoints([onset(500, 0.05)], 0)).toEqual({ points: [0], found: 0 })
  })
})

const lengths = (points: readonly number[], frames: number) =>
  pieceRanges(points, frames).map(({ start, end }) => end - start)

describe('equalPoints', () => {
  it('cuts the whole loop into equal parts from frame 0', () => {
    expect(equalPoints(4, 8_000, GAP)).toEqual([0, 2_000, 4_000, 6_000])
    expect(equalPoints(1, 8_000, GAP)).toEqual([0])
  })

  it('keeps parts within a frame of each other when the length doesn’t divide', () => {
    for (let count = 1; count <= MAX_PIECES; count++) {
      const parts = lengths(equalPoints(count, 100_003, GAP), 100_003)
      expect(parts).toHaveLength(count)
      expect(parts.reduce((sum, part) => sum + part, 0)).toBe(100_003)
      expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
    }
  })

  it('makes no more parts than kit keys, and at least one', () => {
    expect(equalPoints(20, 100_000, GAP)).toHaveLength(MAX_PIECES)
    expect(equalPoints(0, 100_000, GAP)).toEqual([0])
  })

  it('makes fewer parts of a loop too short for them, none under the shortest slice', () => {
    expect(maxEqualPieces(100_000, GAP)).toBe(MAX_PIECES)
    expect(maxEqualPieces(399, GAP)).toBe(3)
    // Every length around the limits, so rounding never leaves a part a frame short.
    for (let frames = GAP; frames < GAP * (MAX_PIECES + 1); frames++) {
      const points = equalPoints(MAX_PIECES, frames, GAP)
      expect(points).toHaveLength(maxEqualPieces(frames, GAP))
      expect(Math.min(...lengths(points, frames))).toBeGreaterThanOrEqual(GAP)
    }
  })

  it('leaves a loop shorter than the shortest slice, or empty, as one piece', () => {
    for (const frames of [0, 1, GAP - 1, GAP, GAP * 2 - 1]) {
      expect(maxEqualPieces(frames, GAP)).toBe(1)
      expect(equalPoints(8, frames, GAP)).toEqual([0])
    }
  })
})

describe('snapEqualPoints', () => {
  const RATE = 48_000
  const REACH = 480

  it('moves each point to a crossing up to 10 ms away, and leaves the rest exact', () => {
    const points = [0, 10_000, 20_000, 30_000]
    const crossings: Record<number, number> = {
      0: 0,
      10_000: 10_000 - REACH,
      20_000: 20_000 + REACH + 1,
      30_000: 30_012,
    }
    expect(snapEqualPoints(points, 40_000, RATE, (frame) => crossings[frame])).toEqual([
      0,
      10_000 - REACH,
      20_000,
      30_012,
    ])
  })

  it('keeps every part, and the shortest slice, when parts are barely long enough', () => {
    const minGap = minSliceFrames(RATE)
    for (const spare of [0, 1, 100, 1_000]) {
      const frames = (minGap + spare) * 4
      const points = equalPoints(4, frames, minGap)
      for (let distance = 0; distance <= 600; distance += 25) {
        // Neighbours pulled towards each other, the worst case.
        const snapped = snapEqualPoints(points, frames, RATE, (frame) =>
          frame === 0 ? 0 : points.indexOf(frame) % 2 ? frame + distance : frame - distance,
        )
        expect(snapped).toHaveLength(4)
        expect(Math.min(...lengths(snapped, frames))).toBeGreaterThanOrEqual(minGap)
      }
    }
  })

  it('leaves a single short piece alone', () => {
    expect(snapEqualPoints([0], 10, RATE, (frame) => frame)).toEqual([0])
  })
})

describe('addPoint', () => {
  it('adds a point in order', () => {
    expect(addPoint([0, 1_000], 500, 2_000, GAP)).toEqual([0, 500, 1_000])
  })

  it('refuses a point too close to another or to the end', () => {
    expect(addPoint([0, 1_000], 950, 2_000, GAP)).toBe('slice.too-close')
    expect(addPoint([0, 1_000], 1_950, 2_000, GAP)).toBe('slice.too-close')
    expect(addPoint([0], -1, 2_000, GAP)).toBe('slice.too-close')
  })

  it('refuses a point past one piece per kit key', () => {
    const full = Array.from({ length: MAX_PIECES }, (_, index) => index * 1_000)
    expect(addPoint(full, 50_000, 60_000, GAP)).toBe('slice.too-many')
  })
})

describe('movePoint and pointLimits', () => {
  it('keeps each piece at least the shortest slice long', () => {
    const points = [100, 1_000, 2_000]
    expect(pointLimits(points, 0, 3_000, GAP)).toEqual({ start: 0, end: 900 })
    expect(pointLimits(points, 1, 3_000, GAP)).toEqual({ start: 200, end: 1_900 })
    expect(pointLimits(points, 2, 3_000, GAP)).toEqual({ start: 1_100, end: 2_900 })
    expect(movePoint(points, 1, 5, 3_000, GAP)).toEqual([100, 200, 2_000])
    expect(movePoint(points, 1, 9_999, 3_000, GAP)).toEqual([100, 1_900, 2_000])
    expect(movePoint(points, 0, -50, 3_000, GAP)).toEqual([0, 1_000, 2_000])
    expect(movePoint(points, 2, 2_500.4, 3_000, GAP)).toEqual([100, 1_000, 2_500])
  })
})

describe('removePoint', () => {
  it('joins a piece to the one before', () => {
    expect(removePoint([0, 500, 900], 1)).toEqual([0, 900])
    expect(removePoint([0, 500], 0)).toEqual([500])
  })

  it('keeps the last piece', () => {
    expect(removePoint([300], 0)).toBe('slice.last-piece')
  })
})

describe('splitPoint', () => {
  it('splits at the most salient hit inside the piece', () => {
    const onsets = [onset(300, 0.2), onset(600, 0.5), onset(980, 0.9)]
    expect(splitPoint([0, 1_000], 0, 2_000, onsets, GAP)).toBe(600)
  })

  it('splits in the middle when the piece has no hit', () => {
    expect(splitPoint([0, 1_000], 1, 2_000, [], GAP)).toBe(1_500)
  })

  it('refuses a piece too short to split, or a full kit', () => {
    expect(splitPoint([0, 150], 0, 2_000, [], GAP)).toBe('slice.too-close')
    const full = Array.from({ length: MAX_PIECES }, (_, index) => index * 1_000)
    expect(splitPoint(full, 0, 20_000, [], GAP)).toBe('slice.too-many')
  })
})
