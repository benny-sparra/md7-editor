/**
 * Notes for the "Learn the MD-7" guide: what each thing on a page is, where it is on the screen,
 * and which control changes it. A note finds its place by the screen's own labels, so the same
 * notes work on the sample tree and on a live one. The words are in the locale files, under
 * `screen.guide.notes.<page>.<id>`.
 */
import type { ScreenPage } from './page'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenNode, type ScreenTree } from './tree'

export type GuideControl = 'keys' | 'm0' | 'm1' | 'aux1' | 'aux2' | 'aux3' | 'fn'

/** The label that marks a note's place, and how far around it the place reaches. */
interface GuideAnchor {
  /** Matched against a label's whole text, trimmed. */
  label: RegExp
  /**
   * `parent`: the box drawn around the label, if it is a small one.
   * `dial`: the label, the arc under it, and the value under that.
   * `row`: the label and the nearest label to its left on the same line.
   */
  reach?: 'parent' | 'dial' | 'row'
}

type FreePlayNoteId =
  | 'mode'
  | 'sound'
  | 'bend'
  | 'mod'
  | 'filter'
  | 'resonance'
  | 'envelope'
  | 'tracking'
  | 'volume'
  | 'octave'
  | 'keys'

export interface GuideNote<Id extends string = string> {
  id: Id
  /** None when nothing on the screen is known to show it: the note is only in the list. */
  anchor?: GuideAnchor
  control?: GuideControl
}

const dial = (caption: string): GuideAnchor => ({
  label: new RegExp(`^${caption}$`),
  reach: 'dial',
})

const FREE_PLAY: GuideNote<FreePlayNoteId>[] = [
  { id: 'mode', anchor: { label: /^(FREE PLAY|STRUM|ARP)$/, reach: 'parent' }, control: 'aux1' },
  { id: 'sound', anchor: { label: /^#\d+$/, reach: 'row' }, control: 'aux2' },
  { id: 'bend', anchor: dial('BND'), control: 'm1' },
  { id: 'mod', anchor: dial('MOD'), control: 'm1' },
  { id: 'filter', anchor: dial('FILT'), control: 'm1' },
  { id: 'resonance', anchor: dial('RES'), control: 'm1' },
  { id: 'envelope', anchor: dial('ENV'), control: 'm1' },
  { id: 'tracking', anchor: dial('KBD'), control: 'm1' },
  { id: 'volume', anchor: { label: /^(SPK|HP|USB) VOL$/, reach: 'dial' }, control: 'fn' },
  { id: 'octave', control: 'm0' },
  { id: 'keys', control: 'keys' },
]

/** Each page that has a guide. Add a page's notes here and its words to the locale files. */
export const GUIDE_NOTES = {
  'free-play': FREE_PLAY,
} satisfies Partial<Record<ScreenPage, GuideNote[]>>

export type GuidePage = keyof typeof GUIDE_NOTES

export const hasGuide = (page: ScreenPage): page is GuidePage => Object.hasOwn(GUIDE_NOTES, page)

/** A rectangle in screen pixels. */
export interface GuideBox {
  x: number
  y: number
  width: number
  height: number
}

/** Edges, with `right` and `bottom` just past the last pixel. */
interface Edges {
  left: number
  top: number
  right: number
  bottom: number
}

const SCREEN: Edges = { left: 0, top: 0, right: SCREEN_WIDTH, bottom: SCREEN_HEIGHT }

/** How far apart a dial's caption, arc and value can be, in pixels. */
const GAP = 12

const edgesOf = (n: ScreenNode): Edges => ({
  left: n.x1,
  top: n.y1,
  right: n.x2 + 1,
  bottom: n.y2 + 1,
})

const intersect = (a: Edges, b: Edges): Edges => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})

const union = (a: Edges, b: Edges): Edges => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
})

const empty = (e: Edges) => e.right <= e.left || e.bottom <= e.top

/**
 * The part of an object that shows: clipped by the screen and every object around it, or null when
 * none of it does. Parents must come before their children, as in a dump, so the walk always ends.
 */
function visible(tree: ScreenTree, node: ScreenNode): Edges | null {
  let shown = intersect(edgesOf(node), SCREEN)
  let current = node
  while (!empty(shown) && current.opacity > 0) {
    if (current.parent === -1) return shown
    const parent = tree.nodes[current.parent]
    if (!parent || current.parent >= current.index) return null
    shown = intersect(shown, edgesOf(parent))
    current = parent
  }
  return null
}

/** Whether `lower` starts just under `upper`, centred within its width. */
function under(upper: Edges, lower: Edges): boolean {
  const centre = (lower.left + lower.right) / 2
  return (
    centre >= upper.left &&
    centre <= upper.right &&
    lower.top >= upper.bottom - GAP / 2 &&
    lower.top <= upper.bottom + GAP
  )
}

function reachFrom(
  tree: ScreenTree,
  label: ScreenNode,
  shown: Edges,
  reach: GuideAnchor['reach'],
): Edges {
  if (reach === 'parent') {
    const parent = tree.nodes[label.parent]
    const box = parent && visible(tree, parent)
    // A parent that covers much of the screen is the page itself, not a box around the label.
    const small =
      box && (box.right - box.left) * (box.bottom - box.top) < (SCREEN_WIDTH * SCREEN_HEIGHT) / 4
    return small ? box : shown
  }
  const siblings = tree.nodes.flatMap((node) => {
    if (node.parent !== label.parent || node === label) return []
    const edges = visible(tree, node)
    return edges ? [{ node, edges }] : []
  })
  if (reach === 'dial') {
    const arc = siblings.find((s) => s.node.kind === 'arc' && under(shown, s.edges))
    if (!arc) return shown
    const value = siblings.find((s) => s.node.kind === 'label' && under(arc.edges, s.edges))
    const whole = union(shown, arc.edges)
    return value ? union(whole, value.edges) : whole
  }
  if (reach === 'row') {
    const [nearest] = siblings
      .filter(
        (s) =>
          s.node.kind === 'label' &&
          s.node.text.trim() &&
          s.edges.right <= shown.left &&
          s.edges.top < shown.bottom &&
          s.edges.bottom > shown.top,
      )
      .sort((a, b) => b.edges.right - a.edges.right)
    return nearest ? union(shown, nearest.edges) : shown
  }
  return shown
}

/**
 * Where each note is on a tree. A note whose label isn't showing, or that has no anchor, is left
 * out. The first showing label that matches wins.
 */
export function findGuideBoxes<Id extends string>(
  tree: ScreenTree,
  notes: readonly GuideNote<Id>[],
): Map<Id, GuideBox> {
  const labels = tree.nodes.flatMap((node) => {
    if (node.kind !== 'label') return []
    const shown = visible(tree, node)
    return shown ? [{ node, shown, text: node.text.trim() }] : []
  })
  const boxes = new Map<Id, GuideBox>()
  for (const { id, anchor } of notes) {
    if (!anchor) continue
    const found = labels.find((label) => anchor.label.test(label.text))
    if (!found) continue
    const { left, top, right, bottom } = reachFrom(tree, found.node, found.shown, anchor.reach)
    boxes.set(id, { x: left, y: top, width: right - left, height: bottom - top })
  }
  return boxes
}
