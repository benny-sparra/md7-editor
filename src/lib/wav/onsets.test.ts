import { describe, expect, it } from 'vitest'

import { breakbeat, breakbeatHits, drumHits, type DrumHit } from '@/test/fixtures/drums'
import { findOnsets, pickOnsets, salienceNeeded, strongest, type Onset } from '@/lib/wav/onsets'

const ms = (value: number, rate: number) => Math.round((value / 1000) * rate)

/** The onset nearest `frame`. */
const nearest = (onsets: readonly Onset[], frame: number) =>
  onsets.reduce((best, onset) =>
    Math.abs(onset.frame - frame) < Math.abs(best.frame - frame) ? onset : best,
  )

const pattern: DrumHit[] = [
  { voice: 'kick', at: 0.1 },
  { voice: 'closedHat', at: 0.35 },
  { voice: 'snare', at: 0.6 },
  { voice: 'closedHat', at: 0.95, level: 0.5 },
  { voice: 'kick', at: 1.1 },
  { voice: 'clap', at: 1.5 },
]

describe('findOnsets', () => {
  for (const rate of [48_000, 44_100]) {
    it(`finds every hit within 2 ms of its start, never after it, at ${rate} Hz`, () => {
      const onsets = pickOnsets(findOnsets([drumHits(pattern, 2, rate)], rate), 50)
      expect(onsets).toHaveLength(pattern.length)
      for (const hit of pattern) {
        const frame = Math.round(hit.at * rate)
        const found = nearest(onsets, frame).frame
        expect(frame - found).toBeGreaterThanOrEqual(0)
        expect(frame - found).toBeLessThanOrEqual(ms(2, rate))
      }
    })
  }

  it('finds the same hits in stereo as in mono', () => {
    const mono = drumHits(pattern, 2)
    const quiet = mono.map((value) => value * 0.5)
    const frames = (onsets: Onset[]) => pickOnsets(onsets, 50).map((onset) => onset.frame)
    expect(frames(findOnsets([mono, quiet], 48_000))).toEqual(frames(findOnsets([mono], 48_000)))
  })

  it('finds every kick and snare of the breakbeat, each within 2 ms', () => {
    const rate = 44_100
    const onsets = pickOnsets(findOnsets(breakbeat(96, rate), rate), 50)
    for (const frame of breakbeatHits(['kick', 'snare'], 96, rate)) {
      const found = nearest(onsets, frame).frame
      expect(Math.abs(frame - found)).toBeLessThanOrEqual(ms(2, rate))
    }
  })

  it('finds nothing between the hits of the breakbeat', () => {
    const rate = 44_100
    const every = breakbeatHits(['kick', 'snare', 'closedHat', 'openHat', 'shaker'], 96, rate)
    for (const onset of pickOnsets(findOnsets(breakbeat(96, rate), rate), 50)) {
      const truth = every.reduce((best, frame) =>
        Math.abs(frame - onset.frame) < Math.abs(best - onset.frame) ? frame : best,
      )
      // A shaker swells in over 18 ms, so its start is less sharp than a drum's.
      expect(Math.abs(truth - onset.frame)).toBeLessThanOrEqual(ms(3, rate))
    }
  })

  it('finds a hit at the very start and one in the last 50 ms', () => {
    const rate = 48_000
    const audio = drumHits(
      [
        { voice: 'snare', at: 0 },
        { voice: 'closedHat', at: 0.96 },
      ],
      1,
    )
    const frames = pickOnsets(findOnsets([audio], rate), 50).map((onset) => onset.frame)
    expect(frames).toHaveLength(2)
    expect(frames[0]).toBe(0)
    expect(Math.abs(frames[1] - ms(960, rate))).toBeLessThanOrEqual(ms(2, rate))
  })

  it('finds no hits in silence, a noise floor or a held tone', () => {
    const rate = 48_000
    expect(findOnsets([new Float32Array(rate)], rate)).toEqual([])
    expect(findOnsets([], rate)).toEqual([])
    const floor = drumHits([], 1, rate, { noise: 0.01 })
    expect(pickOnsets(findOnsets([floor], rate), 100).length).toBeLessThanOrEqual(1)
    const tone = drumHits([], 1, rate, { tone: { hz: 110, level: 0.3 } })
    // The tone starts at frame 0, which is a hit; nothing after it is.
    expect(pickOnsets(findOnsets([tone], rate), 100).map((onset) => onset.frame)).toEqual([0])
  })

  it('finds a hit over a held bass tone', () => {
    const rate = 48_000
    const audio = drumHits([{ voice: 'snare', at: 0.5 }], 1, rate, {
      tone: { hz: 55, level: 0.3 },
    })
    const frames = pickOnsets(findOnsets([audio], rate), 50).map((onset) => onset.frame)
    expect(frames.some((frame) => Math.abs(frame - ms(500, rate)) <= ms(2, rate))).toBe(true)
  })

  it('makes one hit of two closer than the shortest slice, two of two further apart', () => {
    const rate = 48_000
    const count = (gap: number) =>
      pickOnsets(
        findOnsets(
          [
            drumHits(
              [
                { voice: 'closedHat', at: 0.2 },
                { voice: 'closedHat', at: 0.2 + gap },
              ],
              0.6,
              rate,
            ),
          ],
          rate,
        ),
        50,
      ).length
    expect(count(0.02)).toBe(1)
    expect(count(0.08)).toBe(2)
  })

  it('handles audio shorter than one analysis window', () => {
    const audio = drumHits([{ voice: 'closedHat', at: 0 }], 0.01)
    expect(findOnsets([audio], 48_000).map((onset) => onset.frame)).toEqual([0])
  })
})

describe('pickOnsets', () => {
  const onsets = findOnsets(breakbeat(96, 44_100), 44_100)

  it('only adds hits as sensitivity rises', () => {
    for (let low = 0; low <= 100; low += 10) {
      for (let high = low; high <= 100; high += 10) {
        const lower = pickOnsets(onsets, low).map((onset) => onset.frame)
        const higher = new Set(pickOnsets(onsets, high).map((onset) => onset.frame))
        expect(lower.every((frame) => higher.has(frame))).toBe(true)
      }
    }
  })

  it('needs less salience at higher sensitivity, and clamps out-of-range values', () => {
    expect(salienceNeeded(0)).toBeGreaterThan(salienceNeeded(50))
    expect(salienceNeeded(50)).toBeGreaterThan(salienceNeeded(100))
    expect(salienceNeeded(-5)).toBe(salienceNeeded(0))
    expect(salienceNeeded(150)).toBe(salienceNeeded(100))
  })

  it('finds a quiet hat at high sensitivity but not at low', () => {
    const rate = 48_000
    const audio = drumHits(
      [
        { voice: 'snare', at: 0.1 },
        { voice: 'closedHat', at: 0.8, level: 0.06 },
      ],
      1,
      rate,
    )
    const found = (sensitivity: number) =>
      pickOnsets(findOnsets([audio], rate), sensitivity).some(
        (onset) => Math.abs(onset.frame - ms(800, rate)) <= ms(2, rate),
      )
    expect(found(100)).toBe(true)
    expect(found(10)).toBe(false)
  })
})

describe('strongest', () => {
  it('keeps the most salient, in frame order', () => {
    const onsets = [
      { frame: 0, salience: 0.9 },
      { frame: 10, salience: 0.2 },
      { frame: 20, salience: 0.5 },
      { frame: 30, salience: 0.7 },
    ]
    expect(strongest(onsets, 2).map((onset) => onset.frame)).toEqual([0, 30])
    expect(strongest(onsets, 9)).toEqual(onsets)
    expect(strongest(onsets, 0)).toEqual([])
  })
})
