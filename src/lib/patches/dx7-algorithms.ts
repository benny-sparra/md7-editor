/**
 * The DX7's 32 algorithms: where each operator sits in the printed diagrams (from the FM1
 * Editor & Librarian, so both editors draw them alike) and how each one routes its operators
 * (from AMY's `algorithms.c`, the table the MD-7's engine plays).
 */
export type Dx7AlgorithmOperator = {
  /**
   * 0 none; 1 the operator feeds itself back; 2 and 3 a loop back from the operator two rows or
   * one row below; 4 the operator feeds itself, its loop drawn on the left.
   */
  feedback: 0 | 1 | 2 | 3 | 4
  id: 1 | 2 | 3 | 4 | 5 | 6
  link: 0 | 1 | 2 | 3 | 4 | 6 | 7
  x: number
  y: number
}

export type Dx7OperatorRole = 'carrier' | 'modulator'

// Operators on the diagram's output row feed the audio bus directly. Operators
// above that row feed another operator and therefore act as modulators.
export const getDx7OperatorRole = (operator: Dx7AlgorithmOperator): Dx7OperatorRole =>
  operator.y === 3 ? 'carrier' : 'modulator'

const op = (
  id: Dx7AlgorithmOperator['id'],
  x: number,
  y: number,
  link: Dx7AlgorithmOperator['link'],
  feedback: Dx7AlgorithmOperator['feedback'] = 0,
): Dx7AlgorithmOperator => ({ feedback, id, link, x, y })

// Coordinates follow the compact layout printed for the original DX7 algorithms.
// Link and feedback variants preserve the few routings that cannot be represented
// by a simple vertical operator stack (notably algorithms 4 and 6).
export const dx7Algorithms: readonly (readonly Dx7AlgorithmOperator[])[] = [
  [
    op(6, 3, 0, 0, 1),
    op(5, 3, 1, 0),
    op(4, 3, 2, 0),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 3, 0, 0),
    op(5, 3, 1, 0),
    op(4, 3, 2, 0),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0, 1),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 3, 1, 0, 1),
    op(5, 3, 2, 0),
    op(4, 3, 3, 2),
    op(3, 2, 1, 0),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 3, 1, 0, 2),
    op(5, 3, 2, 0),
    op(4, 3, 3, 2),
    op(3, 2, 1, 0),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 2, 0, 1),
    op(5, 4, 3, 2),
    op(4, 3, 2, 0),
    op(3, 3, 3, 1),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 2, 0, 3),
    op(5, 4, 3, 2),
    op(4, 3, 2, 0),
    op(3, 3, 3, 1),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 1, 0, 1),
    op(5, 4, 2, 7),
    op(4, 3, 2, 0),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 1, 0),
    op(5, 4, 2, 7),
    op(4, 3, 2, 0, 4),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 1, 0),
    op(5, 4, 2, 7),
    op(4, 3, 2, 0),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0, 1),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 2, 2, 0),
    op(5, 1, 2, 1),
    op(4, 2, 3, 1),
    op(3, 3, 1, 0, 1),
    op(2, 3, 2, 0),
    op(1, 3, 3, 2),
  ],
  [
    op(6, 2, 2, 0, 1),
    op(5, 1, 2, 1),
    op(4, 2, 3, 1),
    op(3, 3, 1, 0),
    op(2, 3, 2, 0),
    op(1, 3, 3, 2),
  ],
  [
    op(6, 3, 2, 7),
    op(5, 2, 2, 0),
    op(4, 1, 2, 1),
    op(3, 2, 3, 6),
    op(2, 4, 2, 0, 1),
    op(1, 4, 3, 2),
  ],
  [
    op(6, 3, 2, 7, 1),
    op(5, 2, 2, 0),
    op(4, 1, 2, 1),
    op(3, 2, 3, 6),
    op(2, 4, 2, 0),
    op(1, 4, 3, 2),
  ],
  [
    op(6, 4, 1, 7, 1),
    op(5, 3, 1, 0),
    op(4, 3, 2, 0),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 1, 7),
    op(5, 3, 1, 0),
    op(4, 3, 2, 0),
    op(3, 3, 3, 2),
    op(2, 2, 2, 0, 4),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 1, 0, 1),
    op(5, 4, 2, 7),
    op(4, 3, 1, 0),
    op(3, 3, 2, 0),
    op(2, 2, 2, 1),
    op(1, 3, 3, 0),
  ],
  [
    op(6, 4, 1, 0),
    op(5, 4, 2, 7),
    op(4, 3, 1, 0),
    op(3, 3, 2, 0),
    op(2, 2, 2, 1, 4),
    op(1, 3, 3, 0),
  ],
  [
    op(6, 4, 0, 0),
    op(5, 4, 1, 0),
    op(4, 4, 2, 7),
    op(3, 3, 2, 0, 4),
    op(2, 2, 2, 1),
    op(1, 3, 3, 0),
  ],
  [
    op(6, 3, 2, 3, 1),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 2, 1, 0),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 2, 0),
    op(5, 3, 2, 1),
    op(4, 4, 3, 2),
    op(3, 1, 2, 3, 1),
    op(2, 2, 3, 6),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 3, 2, 3),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 1, 2, 3, 1),
    op(2, 2, 3, 1),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 3, 2, 4, 1),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 2, 3, 1),
    op(2, 1, 2, 0),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 3, 2, 3, 1),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 2, 2, 0),
    op(2, 2, 3, 1),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 3, 2, 4, 1),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 2, 3, 1),
    op(2, 1, 3, 1),
    op(1, 0, 3, 1),
  ],
  [
    op(6, 3, 2, 3, 1),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 2, 3, 1),
    op(2, 1, 3, 1),
    op(1, 0, 3, 1),
  ],
  [
    op(6, 4, 2, 0, 1),
    op(5, 3, 2, 1),
    op(4, 4, 3, 2),
    op(3, 2, 2, 0),
    op(2, 2, 3, 6),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 4, 2, 0),
    op(5, 3, 2, 1),
    op(4, 4, 3, 2),
    op(3, 2, 2, 0, 1),
    op(2, 2, 3, 6),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 4, 3, 2),
    op(5, 3, 1, 0, 1),
    op(4, 3, 2, 0),
    op(3, 3, 3, 1),
    op(2, 2, 2, 0),
    op(1, 2, 3, 1),
  ],
  [
    op(6, 4, 2, 0, 1),
    op(5, 4, 3, 2),
    op(4, 3, 2, 0),
    op(3, 3, 3, 1),
    op(2, 2, 3, 1),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 4, 3, 2),
    op(5, 3, 1, 0, 1),
    op(4, 3, 2, 0),
    op(3, 3, 3, 1),
    op(2, 2, 3, 1),
    op(1, 1, 3, 1),
  ],
  [
    op(6, 4, 2, 0, 1),
    op(5, 4, 3, 2),
    op(4, 3, 3, 1),
    op(3, 2, 3, 1),
    op(2, 1, 3, 1),
    op(1, 0, 3, 1),
  ],
  [
    op(6, 5, 3, 2, 1),
    op(5, 4, 3, 1),
    op(4, 3, 3, 1),
    op(3, 2, 3, 1),
    op(2, 1, 3, 1),
    op(1, 0, 3, 1),
  ],
]

/*
  AMY's routing table (`algorithms.c`, after MSFA's), operators 6 down to 1 as the engine runs
  them. Each operator reads one bus as its modulation input, then writes a bus, adds to one, or
  adds to the audio output; two flags mark the ends of the feedback loop.
*/
const OUT_BUS_ONE = 1
const OUT_BUS_TWO = 2
const OUT_ADD = 4
const IN_BUS_ONE = 16
const IN_BUS_TWO = 32
const FB_IN = 64
const FB_OUT = 128

const ROUTING = [
  [0xc1, 0x11, 0x11, 0x14, 0x01, 0x14],
  [0x01, 0x11, 0x11, 0x14, 0xc1, 0x14],
  [0xc1, 0x11, 0x14, 0x01, 0x11, 0x14],
  [0x41, 0x11, 0x94, 0x01, 0x11, 0x14],
  [0xc1, 0x14, 0x01, 0x14, 0x01, 0x14],
  [0x41, 0x94, 0x01, 0x14, 0x01, 0x14],
  [0xc1, 0x11, 0x05, 0x14, 0x01, 0x14],
  [0x01, 0x11, 0xc5, 0x14, 0x01, 0x14],
  [0x01, 0x11, 0x05, 0x14, 0xc1, 0x14],
  [0x01, 0x05, 0x14, 0xc1, 0x11, 0x14],
  [0xc1, 0x05, 0x14, 0x01, 0x11, 0x14],
  [0x01, 0x05, 0x05, 0x14, 0xc1, 0x14],
  [0xc1, 0x05, 0x05, 0x14, 0x01, 0x14],
  [0xc1, 0x05, 0x11, 0x14, 0x01, 0x14],
  [0x01, 0x05, 0x11, 0x14, 0xc1, 0x14],
  [0xc1, 0x11, 0x02, 0x25, 0x05, 0x14],
  [0x01, 0x11, 0x02, 0x25, 0xc5, 0x14],
  [0x01, 0x11, 0x11, 0xc5, 0x05, 0x14],
  [0xc1, 0x14, 0x14, 0x01, 0x11, 0x14],
  [0x01, 0x05, 0x14, 0xc1, 0x14, 0x14],
  [0x01, 0x14, 0x14, 0xc1, 0x14, 0x14],
  [0xc1, 0x14, 0x14, 0x14, 0x01, 0x14],
  [0xc1, 0x14, 0x14, 0x01, 0x14, 0x04],
  [0xc1, 0x14, 0x14, 0x14, 0x04, 0x04],
  [0xc1, 0x14, 0x14, 0x04, 0x04, 0x04],
  [0xc1, 0x05, 0x14, 0x01, 0x14, 0x04],
  [0x01, 0x05, 0x14, 0xc1, 0x14, 0x04],
  [0x04, 0xc1, 0x11, 0x14, 0x01, 0x14],
  [0xc1, 0x14, 0x01, 0x14, 0x04, 0x04],
  [0x04, 0xc1, 0x11, 0x14, 0x04, 0x04],
  [0xc1, 0x14, 0x04, 0x04, 0x04, 0x04],
  [0xc4, 0x04, 0x04, 0x04, 0x04, 0x04],
] as const

/** Who modulates whom in one algorithm. Operators are numbered 1 to 6. */
export interface Dx7Routing {
  /** The operators heard at the output, lowest first. */
  readonly carriers: readonly number[]
  /** Each operator's modulators, lowest first, by operator number less one. */
  readonly modulators: readonly (readonly number[])[]
  /** The loop: `from`'s output feeds back into `to` (the same operator for a self loop). */
  readonly feedback: { readonly from: number; readonly to: number }
}

const ascending = (numbers: readonly number[]) => [...numbers].sort((a, b) => a - b)

/** The routing of `algorithm`, 1 to 32. */
export function dx7Routing(algorithm: number): Dx7Routing {
  const codes: readonly number[] | undefined = ROUTING[algorithm - 1]
  if (codes === undefined) throw new RangeError(`DX7 algorithms are 1 to 32, not ${algorithm}`)
  const buses: number[][] = [[], []]
  const modulators: number[][] = Array.from({ length: 6 }, () => [])
  const carriers: number[] = []
  let from = 0
  let to = 0
  codes.forEach((code, index) => {
    const operator = 6 - index
    if (code & IN_BUS_ONE) modulators[operator - 1] = ascending(buses[0])
    if (code & IN_BUS_TWO) modulators[operator - 1] = ascending(buses[1])
    if (code & FB_IN) to = operator
    if (code & FB_OUT) from = operator
    const bus = code & OUT_BUS_ONE ? 0 : code & OUT_BUS_TWO ? 1 : null
    if (bus === null) carriers.push(operator)
    else buses[bus] = code & OUT_ADD ? [...buses[bus], operator] : [operator]
  })
  return { carriers: ascending(carriers), modulators, feedback: { from, to } }
}
