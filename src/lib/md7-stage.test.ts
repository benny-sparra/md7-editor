import { describe, expect, it } from 'vitest'

import {
  ASSEMBLY_MS,
  assemblyAt,
  dragBy,
  NO_DRAG,
  onPad,
  padAt,
  place,
  stageAt,
  stageBody,
  stagePads,
} from './md7-stage'
import type { Vec2 } from './md7-wireframe'

const middle = (points: readonly Vec2[]) =>
  [0, 1].map((axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length)

/** The sizes the welcome is drawn at: a full-width page, a tablet and a phone. */
const SIZES = [
  [778, 380],
  [394, 380],
  [341, 256],
] as const
/** The middle of the sway and both ends of it. */
const MOMENTS = [0, 10.07, 30.2]
/** Not dragged, then dragged as far as it goes to each side and tilt. */
const DRAGS = [
  NO_DRAG,
  ...[-5, 5].flatMap((yaw) => [-5, 5].map((pitch) => ({ pitch, yaw }))),
  { pitch: 0, yaw: -5 },
  { pitch: 0, yaw: 5 },
]
const POSES = MOMENTS.flatMap((seconds) => DRAGS.map((drag) => ({ seconds, drag })))

describe('the welcome’s MD-7', () => {
  it.each(SIZES)('finds every pad under its own middle at %i by %i', (width, height) => {
    for (const { seconds, drag } of POSES) {
      const stage = stageAt(seconds, width, height, drag)
      stagePads.forEach(({ outline, top }, key) => {
        const [x, y] = middle(place(stage, outline, top))
        expect(padAt(stage, x, y)).toBe(key)
      })
    }
  })

  it.each(SIZES)('lays a letter upright on its pad at %i by %i', (width, height) => {
    for (const { seconds, drag } of POSES) {
      const stage = stageAt(seconds, width, height, drag)
      stagePads.forEach((pad, key) => {
        const [a, b, c, d, e, f] = onPad(stage, pad, 0)
        const at = (x: number, y: number) => padAt(stage, a * x + c * y + e, b * x + d * y + f)
        // A letter's corners, in the model's units.
        for (const x of [-25, 25]) for (const y of [-25, 25]) expect(at(x, y)).toBe(key)
        // Reads left to right and top to bottom, not mirrored or upside down.
        expect(a).toBeGreaterThan(0)
        expect(d).toBeGreaterThan(0)
      })
    }
  })

  it('finds no pad off the device', () => {
    expect(padAt(stageAt(0, 778, 380), 4, 4)).toBeNull()
  })

  it.each(SIZES)('keeps the whole case in the drawing at %i by %i', (width, height) => {
    for (const { seconds, drag } of POSES) {
      const stage = stageAt(seconds, width, height, drag)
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

  it.each([
    ['near', false],
    ['far', true],
  ] as const)('turns and tilts so the grabbed %s side follows the pointer', (_, far) => {
    // The middle of the case's near or far edge.
    const edge = (drag = NO_DRAG) =>
      place(stageAt(0, 778, 380, drag), [[0, far ? 554 : -554]], 0)[0]!
    const [x, y] = edge()
    expect(edge(dragBy(0, NO_DRAG, 40, 0, far))[0]).toBeGreaterThan(x + 10)
    expect(edge(dragBy(0, NO_DRAG, -40, 0, far))[0]).toBeLessThan(x - 10)
    expect(edge(dragBy(0, NO_DRAG, 0, 20, far))[1]).toBeGreaterThan(y)
    expect(edge(dragBy(0, NO_DRAG, 0, -20, far))[1]).toBeLessThan(y)
  })

  it('stops at the end of its turn, and comes straight back from it', () => {
    const end = dragBy(0, NO_DRAG, 5000, 0, true)
    expect(dragBy(0, end, 5000, 0, true)).toEqual(end)
    expect(dragBy(0, end, -10, 0, true).yaw).toBeLessThan(end.yaw)
  })

  it('starts from nothing and ends with every part in place', () => {
    const parts = (ms: number) => {
      const { body, platters, fittings, pads } = assemblyAt(ms)
      return [body, ...platters, fittings, ...pads]
    }
    for (const { shown } of parts(0)) expect(shown).toBe(0)
    // The 13 pads and the Fn key, with the case, two platters and the fittings.
    expect(parts(ASSEMBLY_MS)).toHaveLength(stagePads.length + 1 + 4)
    for (const part of parts(ASSEMBLY_MS)) expect(part).toEqual({ shown: 1, lift: 0 })
    expect(assemblyAt(ASSEMBLY_MS)).toMatchObject({ spin: 0, wave: 1 })
    expect(assemblyAt(ASSEMBLY_MS + 5000)).toEqual(assemblyAt(ASSEMBLY_MS))
  })

  it('lands the pads one after another from C4, onto a case that is already there', () => {
    const landed = (index: number) => {
      let ms = 0
      while (assemblyAt(ms).pads[index].shown < 1 || assemblyAt(ms).pads[index].lift !== 0) ms += 5
      return ms
    }
    const times = assemblyAt(0).pads.map((_, index) => landed(index))
    expect(times).toEqual([...times].sort((a, b) => a - b))
    expect(new Set(times).size).toBe(times.length)
    const first = Array.from({ length: ASSEMBLY_MS }, (_, ms) => ms).find(
      (ms) => assemblyAt(ms).pads[0].shown > 0,
    )!
    expect(assemblyAt(first).body).toEqual({ shown: 1, lift: 0 })
  })
})
