import { describe, expect, it } from 'vitest'

import { dx7Algorithms, dx7Routing, getDx7OperatorRole } from './dx7-algorithms'

const ALGORITHMS = Array.from({ length: 32 }, (_, i) => i + 1)

describe('DX7 algorithm diagrams', () => {
  it('lays out every operator once in each of the 32 algorithms', () => {
    expect(dx7Algorithms).toHaveLength(32)
    for (const algorithm of dx7Algorithms)
      expect(algorithm.map(({ id }) => id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('classifies operators by whether they sit on the output row', () => {
    expect(dx7Algorithms[0].map((operator) => [operator.id, getDx7OperatorRole(operator)])).toEqual(
      [
        [6, 'modulator'],
        [5, 'modulator'],
        [4, 'modulator'],
        [3, 'carrier'],
        [2, 'modulator'],
        [1, 'carrier'],
      ],
    )
    expect(dx7Algorithms[31].map(getDx7OperatorRole)).toEqual(Array(6).fill('carrier'))
  })
})

describe('dx7Routing', () => {
  it('reads AMY’s buses into who modulates whom', () => {
    // 1: 6 → 5 → 4 → 3 and 2 → 1, with 6 feeding itself.
    expect(dx7Routing(1)).toEqual({
      carriers: [1, 3],
      modulators: [[2], [], [4], [5], [6], []],
      feedback: { from: 6, to: 6 },
    })
    // 7: 6 → 5, then 4 and 5 both → 3.
    expect(dx7Routing(7).modulators[2]).toEqual([4, 5])
    // 16: 2, 3 and 5 → 1, through both buses.
    expect(dx7Routing(16)).toMatchObject({
      carriers: [1],
      modulators: [[2, 3, 5], [], [4], [], [6], []],
    })
    // 4: the loop runs from 4 back to 6.
    expect(dx7Routing(4).feedback).toEqual({ from: 4, to: 6 })
    // 22: 6 → 3, 4 and 5.
    expect(dx7Routing(22).modulators.slice(2, 5)).toEqual([[6], [6], [6]])
    expect(dx7Routing(32).carriers).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('agrees with the diagrams on every algorithm’s carriers and feedback', () => {
    for (const number of ALGORITHMS) {
      const routing = dx7Routing(number)
      const layout = dx7Algorithms[number - 1]
      const drawnCarriers = layout
        .filter((operator) => getDx7OperatorRole(operator) === 'carrier')
        .map(({ id }) => id)
        .sort((a, b) => a - b)
      expect(drawnCarriers, `algorithm ${number}`).toEqual(routing.carriers)

      const loop = layout.find((operator) => operator.feedback !== 0)
      expect(loop?.id, `algorithm ${number}`).toBe(routing.feedback.to)
      const rowsBelow = loop?.feedback === 2 ? 2 : loop?.feedback === 3 ? 1 : 0
      const source = layout.find((o) => o.x === loop?.x && o.y === (loop?.y ?? 0) + rowsBelow)
      expect(source?.id, `algorithm ${number}`).toBe(routing.feedback.from)
    }
  })

  it('gives every modulator a place in the chain', () => {
    for (const number of ALGORITHMS) {
      const { carriers, modulators } = dx7Routing(number)
      const modulating = new Set(modulators.flat())
      const all = [...carriers, ...modulating].sort((a, b) => a - b)
      expect(all, `algorithm ${number}`).toEqual([1, 2, 3, 4, 5, 6])
    }
  })

  it('rejects algorithms outside 1 to 32', () => {
    expect(() => dx7Routing(0)).toThrow(RangeError)
    expect(() => dx7Routing(33)).toThrow(RangeError)
  })
})
