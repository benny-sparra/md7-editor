/**
 * The geometry of a DX7 algorithm diagram, as the FM1 Editor & Librarian draws it: operator
 * boxes on a grid, the links that carry each operator's output down to the next row or the
 * output bus, and the feedback loop.
 */
import { dx7Algorithms, getDx7OperatorRole, type Dx7AlgorithmOperator } from './dx7-algorithms'

interface DiagramGrid {
  column: number
  halfHeight: number
  halfWidth: number
  /** How far a feedback loop reaches out from its operator's centre. */
  loop: number
  row: number
}

/** Wide enough for each box to carry its operator's frequency under the number. */
export const DIAGRAM_GRID: DiagramGrid = {
  column: 28,
  halfHeight: 9,
  halfWidth: 12,
  loop: 14,
  row: 22,
}

export const nodeX = (operator: Dx7AlgorithmOperator, grid = DIAGRAM_GRID) =>
  operator.x * grid.column + grid.column / 2
export const nodeY = (operator: Dx7AlgorithmOperator, grid = DIAGRAM_GRID) =>
  operator.y * grid.row + grid.halfHeight + 2.5

export function linkPath(operator: Dx7AlgorithmOperator, grid = DIAGRAM_GRID): string {
  const { column } = grid
  const x = nodeX(operator, grid)
  const y = nodeY(operator, grid) + grid.halfHeight - 0.5
  // The next row's centre, behind its box.
  const next = y + grid.row - grid.halfHeight + 0.5
  /*
    Where links join sideways. Carriers join on the output bus below their boxes; between two
    rows of boxes the join runs through the middle of the gap, so the next row's boxes don't
    cover it (the FM1's drawing puts it at the bus depth on every row).
  */
  const gap = grid.row - grid.halfHeight * 2
  const bus = getDx7OperatorRole(operator) === 'carrier' ? y + 7 : y + 0.5 + gap / 2

  switch (operator.link) {
    case 0:
      return `M ${x} ${y} V ${next}`
    case 1:
      return `M ${x} ${y} V ${bus} H ${x + column}`
    case 2:
      return `M ${x} ${y} V ${bus + 1}`
    case 3:
      return `M ${x} ${y} V ${next} M ${x} ${bus} H ${x + column} V ${next}`
    case 4:
      return `M ${x} ${y} V ${next} M ${x - column} ${next} V ${bus} H ${x + column} V ${next}`
    case 6:
      return `M ${x} ${y} V ${bus} H ${x + column * 2}`
    case 7:
      return `M ${x} ${y} V ${bus} H ${x - column}`
  }
}

export function feedbackPath(
  operator: Dx7AlgorithmOperator,
  grid = DIAGRAM_GRID,
): string | undefined {
  if (operator.feedback === 0) return undefined
  const x = nodeX(operator, grid)
  const y = nodeY(operator, grid)
  const top = y - grid.halfHeight + 0.5
  const rise = y - grid.halfHeight - 3.5
  // Feedback 2 and 3 return from the operator two rows or one row below.
  const returnRows = operator.feedback === 2 ? 2 : operator.feedback === 3 ? 1 : 0
  const back =
    returnRows === 0 ? y + grid.halfHeight + 1.5 : y + returnRows * grid.row + grid.halfHeight + 2.5
  const direction = operator.feedback === 4 ? -1 : 1
  return `M ${x} ${top} V ${rise} H ${x + grid.loop * direction} V ${back} H ${x}`
}

type Point = readonly [number, number]

/** The polylines of an absolute `M`/`V`/`H` path, one per `M`. */
export function pathPolylines(path: string): Point[][] {
  const tokens = path.split(' ')
  const lines: Point[][] = []
  let x = 0
  let y = 0
  for (let index = 0; index < tokens.length;) {
    const command = tokens[index++]
    if (command === 'M') {
      x = Number(tokens[index++])
      y = Number(tokens[index++])
      lines.push([[x, y]])
    } else {
      if (command === 'H') x = Number(tokens[index++])
      else if (command === 'V') y = Number(tokens[index++])
      lines[lines.length - 1].push([x, y])
    }
  }
  return lines
}

interface Bounds {
  maxX: number
  maxY: number
  minX: number
  minY: number
}

/** The extent of everything a diagram draws: boxes plus its links' and loop's polylines. */
function algorithmBounds(operators: readonly Dx7AlgorithmOperator[], grid = DIAGRAM_GRID): Bounds {
  const bounds = { maxX: -Infinity, maxY: -Infinity, minX: Infinity, minY: Infinity }
  const include = (x: number, y: number) => {
    bounds.minX = Math.min(bounds.minX, x)
    bounds.maxX = Math.max(bounds.maxX, x)
    bounds.minY = Math.min(bounds.minY, y)
    bounds.maxY = Math.max(bounds.maxY, y)
  }
  for (const operator of operators) {
    include(nodeX(operator, grid) - grid.halfWidth, nodeY(operator, grid) - grid.halfHeight)
    include(nodeX(operator, grid) + grid.halfWidth, nodeY(operator, grid) + grid.halfHeight)
    for (const path of [linkPath(operator, grid), feedbackPath(operator, grid)]) {
      if (!path) continue
      for (const line of pathPolylines(path)) for (const [x, y] of line) include(x, y)
    }
  }
  return bounds
}

const PADDING = 1.5

/** One frame for every algorithm, so boxes never change scale from one patch to the next. */
const FRAME = dx7Algorithms
  .map((operators) => algorithmBounds(operators))
  .reduce(
    (frame, bounds) => ({
      height: Math.max(frame.height, bounds.maxY - bounds.minY + PADDING * 2),
      width: Math.max(frame.width, bounds.maxX - bounds.minX + PADDING * 2),
    }),
    { height: 0, width: 0 },
  )

export const ALGORITHM_ASPECT = FRAME.width / FRAME.height

/** The view box that centres one algorithm's drawing in the shared frame. */
export function algorithmViewBox(operators: readonly Dx7AlgorithmOperator[]): string {
  const { x, y } = frameOrigin(operators)
  return `${x} ${y} ${FRAME.width} ${FRAME.height}`
}

function frameOrigin(operators: readonly Dx7AlgorithmOperator[]) {
  const bounds = algorithmBounds(operators)
  return {
    x: (bounds.minX + bounds.maxX - FRAME.width) / 2,
    y: (bounds.minY + bounds.maxY - FRAME.height) / 2,
  }
}

/** Where each operator's box stands in the frame, in percent, by operator number less one. */
export function algorithmBoxes(operators: readonly Dx7AlgorithmOperator[], grid = DIAGRAM_GRID) {
  const origin = frameOrigin(operators)
  return [...operators]
    .sort((a, b) => a.id - b.id)
    .map((operator) => ({
      left: ((nodeX(operator, grid) - grid.halfWidth - origin.x) / FRAME.width) * 100,
      top: ((nodeY(operator, grid) - grid.halfHeight - origin.y) / FRAME.height) * 100,
      width: ((grid.halfWidth * 2) / FRAME.width) * 100,
      height: ((grid.halfHeight * 2) / FRAME.height) * 100,
    }))
}
