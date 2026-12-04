import { describe, expect, it } from 'vitest'

import { dx7Algorithms } from './dx7-algorithms'
import {
  DIAGRAM_GRID,
  algorithmViewBox,
  feedbackPath,
  linkPath,
  nodeX,
  nodeY,
  pathPolylines,
} from './dx7-algorithm-layout'

describe('pathPolylines', () => {
  it('reads each M as a new line and V and H as corners', () => {
    expect(pathPolylines('M 1 2 V 5 H 9 M 0 0 V 3')).toEqual([
      [
        [1, 2],
        [1, 5],
        [9, 5],
      ],
      [
        [0, 0],
        [0, 3],
      ],
    ])
  })
})

describe('algorithm diagrams', () => {
  it('keeps every sideways join out from under the operator boxes', () => {
    const { halfWidth, halfHeight } = DIAGRAM_GRID
    const hidden: string[] = []
    dx7Algorithms.forEach((operators, index) => {
      const boxes = operators.map((operator) => ({
        id: operator.id,
        x: nodeX(operator),
        y: nodeY(operator),
      }))
      for (const operator of operators) {
        const paths = [linkPath(operator), feedbackPath(operator)].filter((p) => p !== undefined)
        for (const line of paths.flatMap(pathPolylines)) {
          line.slice(1).forEach(([x2, y2], point) => {
            const [x1, y1] = line[point]
            if (y1 !== y2 || x1 === x2) return
            const under = boxes.find(
              (box) =>
                Math.abs(y1 - box.y) < halfHeight &&
                Math.min(x1, x2) < box.x + halfWidth &&
                Math.max(x1, x2) > box.x - halfWidth,
            )
            if (under) hidden.push(`algorithm ${index + 1}, op ${operator.id} under op ${under.id}`)
          })
        }
      }
    })
    expect(hidden).toEqual([])
  })

  it('frames every algorithm at one size', () => {
    const sizes = new Set(
      dx7Algorithms.map((operators) => algorithmViewBox(operators).split(' ').slice(2).join(' ')),
    )
    expect(sizes.size).toBe(1)
  })
})
