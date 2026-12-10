/**
 * A stand-in for Board A's console, for the emulator and tests: it answers `tre` with a sample
 * Free Play page, in the same record format as the firmware (see `tree.ts`). The page is a sketch
 * made for this editor, not a capture.
 */
import { checkCommand, type LinkOpener } from './link'
import { SCREEN_HEIGHT, SCREEN_WIDTH, TreeReader, type ScreenTree } from './tree'

interface DemoObject {
  parent: number
  cls: 'O' | 'L' | 'N' | 'A' | 'B'
  box: [number, number, number, number]
  radius?: number
  border?: [number, string]
  background?: string
  font?: number
  textColour?: string
  align?: 0 | 1 | 2 | 3
  extras?: string
  text?: string
  points?: [number, number][]
}

const INK = 'e8e6e1'
const DIM = '6a6f7c'

function knob(
  objects: DemoObject[],
  x: number,
  y: number,
  caption: string,
  value: string,
  angle: number,
  colour: string,
) {
  objects.push(
    {
      parent: 1,
      cls: 'L',
      box: [x, y, x + 35, y + 12],
      font: 12,
      textColour: colour,
      align: 2,
      text: caption,
    },
    {
      parent: 1,
      cls: 'A',
      box: [x + 2, y + 14, x + 33, y + 45],
      extras: `0,${angle},0,270,135,3,${colour},255,3,2a2d36,255`,
    },
    {
      parent: 1,
      cls: 'L',
      box: [x, y + 48, x + 35, y + 60],
      font: 12,
      textColour: colour,
      align: 2,
      text: value,
    },
  )
}

/** The sample page as a list of objects, parent first. */
function demoObjects(): DemoObject[] {
  const objects: DemoObject[] = [
    {
      parent: -1,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '08090c',
    },
    {
      parent: 0,
      cls: 'O',
      box: [0, 0, SCREEN_WIDTH - 1, SCREEN_HEIGHT - 1],
      background: '0d0f14',
      radius: 8,
    },
    { parent: 1, cls: 'O', box: [4, 3, 88, 19], radius: 4, border: [1, '4fb8e8'] },
    {
      parent: 2,
      cls: 'L',
      box: [6, 4, 86, 18],
      font: 14,
      textColour: '4fb8e8',
      align: 2,
      text: 'FREE PLAY',
    },
    {
      parent: 1,
      cls: 'L',
      box: [100, 3, 300, 19],
      font: 14,
      textColour: INK,
      align: 1,
      text: 'Demo Patch',
    },
    { parent: 1, cls: 'L', box: [304, 4, 334, 18], font: 12, textColour: DIM, text: '#1' },
  ]
  knob(objects, 96, 22, 'BND', '+0', 135, 'f0a030')
  knob(objects, 136, 22, 'MOD', '0', 0, 'e060c0')
  knob(objects, 176, 22, 'FILT', '127', 270, '4fb8e8')
  knob(objects, 216, 22, 'RES', '64', 136, 'a08af0')
  knob(objects, 96, 82, 'ENV', '64', 136, 'f07090')
  knob(objects, 136, 82, 'KBD', '64', 136, '50d890')
  const wave: [number, number][] = []
  for (let x = 0; x <= 78; x += 3) wave.push([x, Math.round(24 + 16 * Math.sin(x / 7))])
  objects.push(
    {
      parent: 1,
      cls: 'N',
      box: [6, 30, 86, 80],
      extras: `${wave.length},2,40d0b0,1,255`,
      points: wave,
    },
    {
      parent: 1,
      cls: 'L',
      box: [340, 24, 422, 38],
      font: 14,
      textColour: DIM,
      align: 2,
      text: 'SPK VOL',
    },
    {
      parent: 1,
      cls: 'A',
      box: [362, 42, 399, 79],
      extras: '0,216,0,270,135,4,3cc8f0,255,4,2a2d36,255',
    },
    {
      parent: 1,
      cls: 'L',
      box: [340, 82, 422, 96],
      font: 14,
      textColour: '3cc8f0',
      align: 2,
      text: '80%',
    },
    {
      parent: 1,
      cls: 'B',
      box: [260, 120, 330, 126],
      radius: 3,
      background: '2a2d36',
      extras: '60,0,100,50d890',
    },
  )
  return objects
}

/** The sample page as `tre` prints it. */
export function demoTreeDump(): string {
  const objects = demoObjects()
  const lines = ['', '#TREE']
  objects.forEach((o, index) => {
    const [x1, y1, x2, y2] = o.box
    const [bw, bc] = o.border ?? [0, '000000']
    lines.push(
      [
        '#O',
        index,
        o.parent,
        o.cls,
        x1,
        y1,
        x2,
        y2,
        o.radius ?? 0,
        bw,
        bc,
        255,
        o.background ?? '000000',
        o.background ? 255 : 0,
        255,
        `m${o.font ?? 14}`,
        o.textColour ?? INK,
        o.align ?? 0,
        0,
        o.extras ?? '',
        o.text ?? '',
      ].join('|'),
    )
    if (o.points) lines.push(`#P|${index},${o.points.flat().join(',')}`)
  })
  lines.push(`#ENDTREE ${objects.length}`, '')
  return lines.join('\r\n')
}

/** The sample page as a tree, for the guide. */
export function demoTree(): ScreenTree {
  for (const event of new TreeReader().push(demoTreeDump())) {
    if (event.type === 'tree') return event.tree
  }
  return { nodes: [] }
}

/** A link that answers `tre` with the sample page, a moment later, as the device would. */
export const demoOpener: LinkOpener = async ({ onText }) => {
  let open = true
  return {
    async send(command) {
      checkCommand(command)
      if (!open) return
      const reply = command === 'tre' ? demoTreeDump() : ''
      setTimeout(() => {
        if (open && reply) onText(reply)
      }, 20)
    },
    async close() {
      open = false
    },
  }
}
