/**
 * Where the Drum Looper draws its voices and their steps. The rows are found by their shape and not
 * by the drums' names, which can be anything: a voice can play a sample from the card.
 */
import type { GuideBox } from './guide'
import type { ScreenNode, ScreenTree } from './tree'

const VOICES = 7
const STEPS = 16

export interface LooperRow {
  /** The drum's name as the MD-7 shows it, which may be cut short. */
  name: string
  /** The colour it shows the name and hits in, `rrggbb`. */
  colour: string
  /** The space the name has, up to the first step. */
  voice: GuideBox
  steps: GuideBox[]
}

const boxOf = ({ x1, y1, x2, y2 }: ScreenNode): GuideBox => ({
  x: x1,
  y: y1,
  width: x2 - x1 + 1,
  height: y2 - y1 + 1,
})

/** The seven rows from the top, or `null` when the page isn't laid out as a Drum Looper. */
export function findLooperRows({ nodes }: ScreenTree): LooperRow[] | null {
  const rows = nodes.flatMap((label): LooperRow[] => {
    const row = label.kind === 'label' ? nodes[label.parent] : undefined
    if (!row) return []
    const steps = nodes
      .filter(
        (node) =>
          node.kind === 'object' &&
          node.parent === row.parent &&
          node.index !== row.index &&
          node.y1 === row.y1 &&
          node.y2 === row.y2 &&
          node.x1 > row.x1 &&
          node.x2 > node.x1,
      )
      .sort((a, b) => a.x1 - b.x1)
      .map(boxOf)
    if (steps.length !== STEPS) return []
    const whole = boxOf(row)
    return [
      {
        name: label.text.trim(),
        colour: label.textColour,
        voice: { ...whole, width: steps[0].x - whole.x },
        steps,
      },
    ]
  })
  return rows.length === VOICES ? rows.sort((a, b) => a.voice.y - b.voice.y) : null
}
