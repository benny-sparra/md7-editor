/**
 * Board A's widget-tree dump: what its USB console prints for `tre` (ref 02 §6). One `#O` record
 * per visible LVGL object, parent first (which is also paint order), between `#TREE` and
 * `#ENDTREE <count>`, with polyline points in `#P` records after their line. Geometry is absolute
 * screen pixels and colours are `rrggbb`.
 *
 * The console also carries the firmware's log, which can land between records, so `TreeReader`
 * passes other lines through as log lines. Everything here is untrusted input: records are checked
 * field by field, and a dump that breaks a rule is dropped whole.
 */

export const SCREEN_WIDTH = 428
export const SCREEN_HEIGHT = 142

/** Limits on one dump. The firmware sends about 100 objects and a 64-point scope trace. */
const MAX_NODES = 2000
const MAX_POINTS = 4096
const MAX_LINE = 4096
const MAX_TEXT = 256
const MAX_COORD = 32767

type NodeKind = 'object' | 'label' | 'line' | 'arc' | 'bar'
type TextAlign = 'left' | 'center' | 'right'

interface LineStyle {
  width: number
  colour: string
  rounded: boolean
  opacity: number
  /** Points relative to the object's top-left corner. */
  points: [number, number][]
  /** How many points the record said follow. */
  expected: number
}

export interface ArcStroke {
  width: number
  colour: string
  opacity: number
}

interface ArcStyle {
  /** Degrees clockwise from three o'clock, before `rotation`. */
  start: number
  end: number
  backgroundStart: number
  backgroundEnd: number
  rotation: number
  indicator: ArcStroke
  track: ArcStroke
}

interface BarStyle {
  value: number
  min: number
  max: number
  colour: string
  /** Fills from the middle, for values either side of zero. */
  symmetrical: boolean
}

export interface ScreenNode {
  index: number
  /** -1 for the screen itself. */
  parent: number
  kind: NodeKind
  x1: number
  y1: number
  x2: number
  y2: number
  radius: number
  borderWidth: number
  borderColour: string
  borderOpacity: number
  background: string
  backgroundOpacity: number
  /** The background runs from `background` to this; only the live mirror sends it. */
  gradient?: { colour: string; direction: 'across' | 'down' }
  /** Applies to the object and everything inside it. */
  opacity: number
  /** Font size in pixels, from the Montserrat size the firmware names. */
  fontSize: number
  textColour: string
  textAlign: TextAlign
  /** Children are cropped to this object's rounded corners. */
  clipCorner: boolean
  text: string
  line?: LineStyle
  arc?: ArcStyle
  bar?: BarStyle
}

export interface ScreenTree {
  nodes: ScreenNode[]
}

export type TreeRejection =
  'bad-record' | 'bad-order' | 'bad-points' | 'too-large' | 'count-mismatch' | 'line-too-long'

export type TreeReaderEvent =
  | { type: 'tree'; tree: ScreenTree }
  | { type: 'rejected'; reason: TreeRejection }
  | { type: 'log'; line: string }

const KIND: Record<string, NodeKind> = { O: 'object', L: 'label', N: 'line', A: 'arc', B: 'bar' }
const ALIGN: TextAlign[] = ['left', 'left', 'center', 'right']
const COLOUR = /^[0-9a-fA-F]{6}$/
const INTEGER = /^-?\d{1,6}$/
const FONT = /^m(\d{2})$/

class RecordError extends Error {
  readonly reason: TreeRejection
  constructor(reason: TreeRejection) {
    super(reason)
    this.reason = reason
  }
}

function int(value: string | undefined, min = -MAX_COORD, max = MAX_COORD): number {
  if (value === undefined || !INTEGER.test(value)) throw new RecordError('bad-record')
  const n = Number(value)
  if (n < min || n > max) throw new RecordError('bad-record')
  return n
}

function colour(value: string | undefined): string {
  if (value === undefined || !COLOUR.test(value)) throw new RecordError('bad-record')
  return value.toLowerCase()
}

const opacity = (value: string | undefined) => int(value, 0, 255)

function fontSize(value: string): number {
  const match = FONT.exec(value)
  // `?` is a font the firmware has no name for; 14 px is LVGL's default.
  return match ? Math.min(48, Math.max(8, Number(match[1]))) : 14
}

/** Parses one `#O|…` record. Older firmware leaves out the clip-corner field. */
export function parseRecord(line: string): ScreenNode {
  const f = line.split('|')
  if (f[0] !== '#O' || (f.length !== 21 && f.length !== 20)) throw new RecordError('bad-record')
  const hasClip = f.length === 21
  const kind = KIND[f[3] ?? '']
  if (!kind) throw new RecordError('bad-record')
  const extras = (hasClip ? f[19] : f[18]) ?? ''
  const text = (hasClip ? f[20] : f[19]) ?? ''
  if (text.length > MAX_TEXT) throw new RecordError('bad-record')
  const node: ScreenNode = {
    index: int(f[1], 0, MAX_NODES),
    parent: int(f[2], -1, MAX_NODES),
    kind,
    x1: int(f[4]),
    y1: int(f[5]),
    x2: int(f[6]),
    y2: int(f[7]),
    radius: int(f[8], 0),
    borderWidth: int(f[9], 0, 255),
    borderColour: colour(f[10]),
    borderOpacity: opacity(f[11]),
    background: colour(f[12]),
    backgroundOpacity: opacity(f[13]),
    opacity: opacity(f[14]),
    fontSize: fontSize(f[15] ?? ''),
    textColour: colour(f[16]),
    textAlign: ALIGN[int(f[17], 0, 3)] ?? 'left',
    clipCorner: hasClip ? int(f[18], 0, 1) === 1 : false,
    text: kind === 'label' ? text : '',
  }
  if (node.x2 < node.x1 - 1 || node.y2 < node.y1 - 1) throw new RecordError('bad-record')
  const e = extras === '' ? [] : extras.split(',')
  if (kind === 'line') {
    node.line = {
      expected: int(e[0], 0, MAX_POINTS),
      width: int(e[1], 0, 255),
      colour: colour(e[2]),
      rounded: int(e[3], 0, 1) === 1,
      opacity: opacity(e[4]),
      points: [],
    }
  } else if (kind === 'arc') {
    if (e.length !== 11) throw new RecordError('bad-record')
    node.arc = {
      start: int(e[0], -720, 720),
      end: int(e[1], -720, 720),
      backgroundStart: int(e[2], -720, 720),
      backgroundEnd: int(e[3], -720, 720),
      rotation: int(e[4], -720, 720),
      indicator: { width: int(e[5], 0, 255), colour: colour(e[6]), opacity: opacity(e[7]) },
      track: { width: int(e[8], 0, 255), colour: colour(e[9]), opacity: opacity(e[10]) },
    }
  } else if (kind === 'bar') {
    if (e.length !== 4 && !(e.length === 5 && e[4] === 'sym')) throw new RecordError('bad-record')
    node.bar = {
      value: int(e[0]),
      min: int(e[1]),
      max: int(e[2]),
      colour: colour(e[3]),
      symmetrical: e[4] === 'sym',
    }
  }
  return node
}

/**
 * Splits console text into lines and assembles each dump. Feed it text as it arrives; it returns
 * whatever finished in that chunk.
 */
export class TreeReader {
  private pending = ''
  private nodes: ScreenNode[] | null = null
  private points = 0
  private failed: TreeRejection | null = null
  private skipping = false

  push(chunk: string): TreeReaderEvent[] {
    const events: TreeReaderEvent[] = []
    const lines = (this.pending + chunk).split('\n')
    this.pending = lines.pop() ?? ''
    for (const raw of lines) {
      // The end of a line already dropped for its length.
      if (this.skipping) {
        this.skipping = false
        continue
      }
      this.line(raw.replace(/\r$/, ''), events)
    }
    // Checked after this chunk's whole lines, so a `#TREE` among them can't clear the failure.
    if (this.pending.length > MAX_LINE) {
      this.pending = ''
      this.skipping = true
      if (this.nodes) this.failed ??= 'line-too-long'
    }
    return events
  }

  private line(line: string, events: TreeReaderEvent[]) {
    if (line.length > MAX_LINE) {
      if (this.nodes) this.failed ??= 'line-too-long'
      return
    }
    if (line === '#TREE') {
      this.nodes = []
      this.points = 0
      this.failed = null
      return
    }
    const nodes = this.nodes
    if (!nodes) {
      if (line.trim()) events.push({ type: 'log', line })
      return
    }
    if (line.startsWith('#ENDTREE')) {
      const count = /^#ENDTREE (\d+)$/.exec(line)
      const reason =
        this.failed ?? (count && Number(count[1]) === nodes.length ? null : 'count-mismatch')
      events.push(reason ? { type: 'rejected', reason } : { type: 'tree', tree: { nodes } })
      this.nodes = null
      return
    }
    if (this.failed) return
    try {
      if (line.startsWith('#O|')) this.record(line, nodes)
      else if (line.startsWith('#P|')) this.pointRecord(line, nodes)
      else if (line.trim()) events.push({ type: 'log', line })
    } catch (error) {
      this.failed = error instanceof RecordError ? error.reason : 'bad-record'
    }
  }

  private record(line: string, nodes: ScreenNode[]) {
    if (nodes.length >= MAX_NODES) throw new RecordError('too-large')
    const node = parseRecord(line)
    // Records arrive in walk order: numbered from 0, each after its parent.
    const first = nodes.length === 0
    if (node.index !== nodes.length) throw new RecordError('bad-order')
    if (first ? node.parent !== -1 : node.parent < 0 || node.parent >= node.index) {
      throw new RecordError('bad-order')
    }
    nodes.push(node)
  }

  private pointRecord(line: string, nodes: ScreenNode[]) {
    const values = line.slice(3).split(',')
    const node = nodes[int(values[0], 0, MAX_NODES)]
    const style = node?.line
    if (!style || values.length % 2 !== 1) throw new RecordError('bad-points')
    for (let i = 1; i < values.length; i += 2) {
      if (style.points.length >= style.expected || ++this.points > MAX_POINTS) {
        throw new RecordError('bad-points')
      }
      style.points.push([int(values[i]), int(values[i + 1])])
    }
  }
}

/** Every label's text, in paint order, for a text alternative to the picture. */
export function screenTexts(tree: ScreenTree): string[] {
  return tree.nodes.map((node) => node.text.trim()).filter(Boolean)
}
