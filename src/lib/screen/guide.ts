/**
 * Notes for the "MD-7 Screen" window: what each thing on a page is, where it is on the screen,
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
   * `setting`: the small box drawn around the label, or where there is none, the label and its
   * value to the right. That list scrolls, so a label cut off by the screen's edge has no place.
   * `stack`: the label and the labels under it that start at the same place.
   * `grid`: everything to the right of that stack, up to the edge of the screen.
   */
  reach?: 'parent' | 'dial' | 'row' | 'setting' | 'stack' | 'grid'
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

type SettingsNoteId =
  'usbAudio' | 'dualOut' | 'led' | 'notch' | 'diagnostics' | 'firmware' | 'midiClock' | 'move'

export interface GuideNote<Id extends string = string> {
  id: Id
  /** A fixed place on the page as it is usually laid out, for something no label marks. */
  at?: GuideBox
  /** None when nothing on the screen is known to show it: the note has no marker on it. */
  anchor?: GuideAnchor
  /** The object drawn with a border of this colour, such as the chosen one of several. */
  outline?: string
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
  // The meter of five steps under the scope.
  { id: 'octave', at: { x: 4, y: 124, width: 84, height: 18 }, control: 'm0' },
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
  { id: 'chosen', outline: '00ffcc', control: 'm0' },
  // The patch's name, whatever it is.
  { id: 'patch', at: { x: 110, y: 124, width: 156, height: 16 }, control: 'aux2' },
  { id: 'load', anchor: { label: /^AUX1: Load WAV/ }, control: 'aux1' },
  { id: 'octave', control: 'm1' },
]

const SEQUENCER: GuideNote<SequencerNoteId>[] = [
  {
    id: 'transport',
    anchor: { label: /^(STOP|PLAY|REC|ARMED)$/, reach: 'parent' },
    control: 'aux2',
  },
  // It names the track instead while the left half of M0 picks one.
  { id: 'effect', anchor: { label: /^(FX [A-Z]|TRACK \d)/, reach: 'parent' }, control: 'm0' },
  { id: 'master', anchor: { label: /\bBPM\b/ }, control: 'aux3' },
  // The four track badges, down the left edge.
  { id: 'tracks', at: { x: 2, y: 27, width: 22, height: 110 }, control: 'm0' },
  // What the first track plays, its octave and its length.
  { id: 'settings', at: { x: 30, y: 27, width: 190, height: 20 }, control: 'aux2' },
  // The first track's steps.
  { id: 'loop', at: { x: 226, y: 27, width: 200, height: 20 }, control: 'aux1' },
  { id: 'step', at: { x: 160, y: 2, width: 56, height: 18 }, control: 'm1' },
  { id: 'notes', control: 'keys' },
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

/** A Settings row, found by any of the names it has had. */
const settingsRow = (...names: string[]): GuideAnchor => ({
  label: new RegExp(`^(${names.join('|')})$`),
  reach: 'setting',
})

/** The Settings rows: the name in firmware before 1.0.5, then the one since, where it changed. */
export const SETTINGS_ROWS = {
  usbAudio: settingsRow('USB-Audio'),
  dualOut: settingsRow('Dual Out', 'Dual Audio Output'),
  led: settingsRow('LED Bright', 'LED Brightness'),
  notch: settingsRow('Disc Notch Zero', 'Set Disc Zero Point'),
  diagnostics: settingsRow('Diagnostics'),
  firmware: settingsRow('Firmware', 'Firmware Update'),
  // A row from 17 December 2026. Since 1.0.5 it is on a page of its own, behind the Developer row.
  midiClock: settingsRow('MIDI Clock', 'Developer'),
}

const SETTINGS: GuideNote<SettingsNoteId>[] = [
  { id: 'usbAudio', anchor: SETTINGS_ROWS.usbAudio, control: 'aux1' },
  { id: 'dualOut', anchor: SETTINGS_ROWS.dualOut, control: 'aux1' },
  { id: 'led', anchor: SETTINGS_ROWS.led, control: 'm1' },
  { id: 'notch', anchor: SETTINGS_ROWS.notch, control: 'aux1' },
  { id: 'diagnostics', anchor: SETTINGS_ROWS.diagnostics, control: 'aux1' },
  { id: 'firmware', anchor: SETTINGS_ROWS.firmware, control: 'aux1' },
  { id: 'midiClock', anchor: SETTINGS_ROWS.midiClock, control: 'aux1' },
  // Firmware 1.0.5 has no such line.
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
): Edges | null {
  if (reach === 'parent' || reach === 'setting') {
    const parent = tree.nodes[label.parent]
    const box = parent && visible(tree, parent)
    // A parent that covers much of the screen is the page itself, not a box around the label.
    const small =
      box && (box.right - box.left) * (box.bottom - box.top) < (SCREEN_WIDTH * SCREEN_HEIGHT) / 4
    if (small) return box
    if (reach === 'parent') return shown
    if (label.y1 < SCREEN.top || label.y2 >= SCREEN.bottom) return null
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
  if (reach === 'row' || reach === 'setting') {
    const line = siblings.filter(
      (s) =>
        s.node.kind === 'label' &&
        s.node.text.trim() &&
        s.edges.top < shown.bottom &&
        s.edges.bottom > shown.top,
    )
    const [nearest] =
      reach === 'row'
        ? line
            .filter((s) => s.edges.left < shown.left)
            .sort((a, b) => b.edges.right - a.edges.right)
        : line.filter((s) => s.edges.left > shown.left).sort((a, b) => a.edges.left - b.edges.left)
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

const channels = (colour: string) =>
  [0, 2, 4].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))

/** The live screen's colours come in 16 bits, so they are a shade off the ones in the firmware. */
const sameColour = (a: string, b: string) =>
  channels(a).every((value, index) => Math.abs(value - channels(b)[index]) <= 8)

const contains = (outer: ScreenNode, inner: ScreenNode) =>
  inner.x1 >= outer.x1 && inner.x2 <= outer.x2 && inner.y1 >= outer.y1 && inner.y2 <= outer.y2

/**
 * A window drawn over most of the page, hiding some of the page's own labels, such as the Sequencer's
 * settings. What is under it can't be seen.
 */
function popupOf(tree: ScreenTree): ScreenNode | undefined {
  const half = (SCREEN_WIDTH * SCREEN_HEIGHT) / 2
  return tree.nodes
    .filter((node) => {
      const shown = visible(tree, node)
      return (
        node.kind === 'object' &&
        node.backgroundOpacity === 255 &&
        shown !== null &&
        (shown.right - shown.left) * (shown.bottom - shown.top) > half &&
        tree.nodes.some(
          (other) =>
            other.kind === 'label' &&
            other.parent === node.parent &&
            other.index < node.index &&
            contains(node, other),
        )
      )
    })
    .at(-1)
}

/**
 * Where each note is on a tree. A note whose label isn't showing, or that has no place, is left
 * out. The first showing label that matches wins.
 */
export function findGuideBoxes<Id extends string>(
  tree: ScreenTree,
  notes: readonly GuideNote<Id>[],
): Map<Id, GuideBox> {
  const popup = popupOf(tree)
  const labels = tree.nodes.flatMap((node) => {
    if (node.kind !== 'label' || (popup && node.index < popup.index)) return []
    const shown = visible(tree, node)
    return shown ? [{ node, shown, text: node.text.trim() }] : []
  })
  const boxes = new Map<Id, GuideBox>()
  const place = (id: Id, { left, top, right, bottom }: Edges) =>
    boxes.set(id, { x: left, y: top, width: right - left, height: bottom - top })
  for (const { id, anchor, at, outline } of notes) {
    if (at && !popup) boxes.set(id, at)
    if (outline && !popup) {
      const drawn = tree.nodes.find(
        (node) =>
          node.borderWidth > 0 && node.borderOpacity > 0 && sameColour(node.borderColour, outline),
      )
      const shown = drawn && visible(tree, drawn)
      if (shown) place(id, shown)
    }
    if (!anchor) continue
    const found = labels.find((label) => anchor.label.test(label.text))
    const reached = found && reachFrom(tree, found.node, found.shown, anchor.reach)
    if (reached) place(id, reached)
  }
  return boxes
}
