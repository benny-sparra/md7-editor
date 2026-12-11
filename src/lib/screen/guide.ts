/**
 * Notes for the "Learn the MD-7" guide: what each thing on a page is, where it is on the screen,
 * and which control changes it. A note finds its place by the screen's own labels, so it doesn't
 * depend on where the page draws them. The words are in the locale files, under
 * `screen.guide.notes.<page>.<id>`.
 */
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
   * `stack`: the label and the labels under it that start at the same place.
   * `grid`: everything to the right of that stack, up to the edge of the screen.
   */
  reach?: 'parent' | 'dial' | 'row' | 'stack' | 'grid'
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

type DrumLooperNoteId = 'voices' | 'pattern' | 'step' | 'tempo' | 'state'

type BeatSamplerNoteId = 'kit' | 'chosen' | 'patch' | 'load' | 'octave'

type SequencerNoteId =
  'transport' | 'effect' | 'master' | 'tracks' | 'settings' | 'loop' | 'step' | 'notes'

type TurntableNoteId = 'file' | 'browse' | 'position' | 'pitch' | 'platter' | 'keys'

type MidiNoteId = 'bluetooth' | 'usb' | 'channel' | 'rows' | 'discs' | 'move'

type SettingsNoteId = 'usbAudio' | 'dualOut' | 'led' | 'notch' | 'diagnostics' | 'firmware' | 'move'

export interface GuideNote<Id extends string = string> {
  id: Id
  /** A fixed place, for something no label marks. */
  at?: GuideBox
  /** None when nothing on the screen is known to show it: the note has no marker on it. */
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

/** The top voice's name. Its row doesn't move when another drum is put on a lower one. */
const TOP_VOICE = /^Kick$/

const DRUM_LOOPER: GuideNote<DrumLooperNoteId>[] = [
  { id: 'voices', anchor: { label: TOP_VOICE, reach: 'stack' }, control: 'aux1' },
  { id: 'pattern', anchor: { label: TOP_VOICE, reach: 'grid' }, control: 'keys' },
  { id: 'step', anchor: { label: /^\d{1,2}$/ }, control: 'm1' },
  { id: 'tempo', anchor: { label: /^BPM$/, reach: 'row' }, control: 'aux2' },
  { id: 'state', anchor: { label: /^(PLAY|PAUSE|EDIT)$/ }, control: 'aux3' },
]

const BEAT_SAMPLER: GuideNote<BeatSamplerNoteId>[] = [
  { id: 'kit', at: { x: 6, y: 88, width: 414, height: 34 }, control: 'keys' },
  // The A♯ the sample page has chosen.
  { id: 'chosen', at: { x: 298, y: 38, width: 38, height: 50 }, control: 'm0' },
  { id: 'patch', anchor: { label: /^- EMPTY -$/ }, control: 'aux2' },
  { id: 'load', anchor: { label: /^AUX1: Load WAV/ }, control: 'aux1' },
  { id: 'octave', control: 'm1' },
]

const SEQUENCER: GuideNote<SequencerNoteId>[] = [
  { id: 'transport', anchor: { label: /^(STOP|PLAY|REC)$/, reach: 'parent' }, control: 'aux2' },
  { id: 'effect', anchor: { label: /^M0 FX/, reach: 'parent' }, control: 'm0' },
  { id: 'master', anchor: { label: /\bBPM\b/ }, control: 'aux3' },
  // The four track badges, down the left edge.
  { id: 'tracks', at: { x: 4, y: 20, width: 24, height: 89 }, control: 'm0' },
  { id: 'settings', anchor: { label: /^(NOTES|SAMPLER)\b/ }, control: 'aux2' },
  // The first track's lane.
  { id: 'loop', at: { x: 32, y: 36, width: 392, height: 8 }, control: 'aux1' },
  { id: 'step', at: { x: 8, y: 116, width: 53, height: 24 }, control: 'm1' },
  { id: 'notes', anchor: { label: /^EMPTY$/ }, control: 'keys' },
]

const TURNTABLE: GuideNote<TurntableNoteId>[] = [
  // The file's name, whatever it is.
  { id: 'file', at: { x: 11, y: 31, width: 260, height: 26 }, control: 'aux1' },
  { id: 'browse', anchor: { label: /^AUX1 NEXT/ }, control: 'aux2' },
  // The position, the deck's state and the progress bar.
  { id: 'position', at: { x: 11, y: 61, width: 260, height: 38 }, control: 'aux3' },
  { id: 'pitch', at: { x: 11, y: 101, width: 260, height: 38 }, control: 'm0' },
  { id: 'platter', at: { x: 305, y: 36, width: 100, height: 100 }, control: 'm1' },
  { id: 'keys', control: 'keys' },
]

/** A row of the MIDI page: its name and its value. */
const midiRow = (y: number): GuideBox => ({ x: 4, y, width: 200, height: 18 })

const MIDI: GuideNote<MidiNoteId>[] = [
  { id: 'bluetooth', at: midiRow(13), control: 'aux3' },
  { id: 'usb', at: midiRow(31), control: 'aux3' },
  { id: 'channel', at: midiRow(49), control: 'aux3' },
  // The four disc rows.
  { id: 'rows', at: { x: 4, y: 67, width: 110, height: 72 }, control: 'aux3' },
  // What each disc is set to, under its picture.
  { id: 'discs', at: { x: 214, y: 8, width: 213, height: 127 }, control: 'm0' },
  { id: 'move', control: 'aux1' },
]

/** A Settings row, found by its name. */
const settingsRow = (name: string): GuideAnchor => ({
  label: new RegExp(`^${name}$`),
  reach: 'parent',
})

const SETTINGS: GuideNote<SettingsNoteId>[] = [
  { id: 'usbAudio', anchor: settingsRow('USB-Audio'), control: 'aux1' },
  { id: 'dualOut', anchor: settingsRow('Dual Out'), control: 'aux1' },
  { id: 'led', anchor: settingsRow('LED Bright'), control: 'm1' },
  { id: 'notch', anchor: settingsRow('Disc Notch Zero'), control: 'aux1' },
  { id: 'diagnostics', anchor: settingsRow('Diagnostics'), control: 'aux1' },
  { id: 'firmware', anchor: settingsRow('Firmware'), control: 'aux1' },
  { id: 'move', anchor: { label: /^AUX1 = act/ }, control: 'm0' },
]

/** Each page that has a guide. Add a page's notes here and its words to the locale files. */
export const GUIDE_NOTES = {
  'free-play': FREE_PLAY,
  'drum-looper': DRUM_LOOPER,
  'beat-sampler': BEAT_SAMPLER,
  sequencer: SEQUENCER,
  turntable: TURNTABLE,
  midi: MIDI,
  settings: SETTINGS,
} satisfies Record<string, GuideNote[]>

export type GuidePage = keyof typeof GUIDE_NOTES

/** `<page>.<id>`, for the notes each page really has. */
export type GuideNoteKey = {
  [P in GuidePage]: `${P}.${(typeof GUIDE_NOTES)[P][number]['id']}`
}[GuidePage]

/** The modes, in the order the MD-7's mode menu lists them. */
export const MODES: readonly GuidePage[] = [
  'free-play',
  'drum-looper',
  'beat-sampler',
  'sequencer',
  'turntable',
  'midi',
  'settings',
]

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
          s.edges.left < shown.left &&
          s.edges.top < shown.bottom &&
          s.edges.bottom > shown.top,
      )
      .sort((a, b) => b.edges.right - a.edges.right)
    return nearest ? union(shown, nearest.edges) : shown
  }
  if (reach === 'stack' || reach === 'grid') {
    // The device puts each name in a row of its own, so these needn't share a parent.
    const stack = tree.nodes
      .filter((node) => node.kind === 'label' && node.x1 === label.x1 && node.y1 > label.y1)
      .reduce((whole, node) => {
        const edges = visible(tree, node)
        return edges ? union(whole, edges) : whole
      }, shown)
    return reach === 'stack' ? stack : { ...stack, left: stack.right, right: SCREEN.right }
  }
  return shown
}

/**
 * Where each note is on a tree. A note whose label isn't showing, or that has no place, is left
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
  for (const { id, anchor, at } of notes) {
    if (at) boxes.set(id, at)
    if (!anchor) continue
    const found = labels.find((label) => anchor.label.test(label.text))
    if (!found) continue
    const { left, top, right, bottom } = reachFrom(tree, found.node, found.shown, anchor.reach)
    boxes.set(id, { x: left, y: top, width: right - left, height: bottom - top })
  }
  return boxes
}
