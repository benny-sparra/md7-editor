import { describe, expect, it } from 'vitest'

import {
  beatSamplerTree,
  demoTree,
  drumLooperTree,
  midiTree,
  sequencerTree,
  settingsTree,
  turntableTree,
} from './demo'
import { GUIDE_NOTES, findGuideBoxes, type GuideNote } from './guide'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenNode, type ScreenTree } from './tree'

const notes = GUIDE_NOTES['free-play']

/** An object over the whole screen, then the given ones, each its child unless it says otherwise. */
function treeOf(...objects: Partial<ScreenNode>[]): ScreenTree {
  const screen: ScreenNode = {
    index: 0,
    parent: -1,
    kind: 'object',
    x1: 0,
    y1: 0,
    x2: SCREEN_WIDTH - 1,
    y2: SCREEN_HEIGHT - 1,
    radius: 0,
    borderWidth: 0,
    borderColour: '000000',
    borderOpacity: 0,
    background: '000000',
    backgroundOpacity: 0,
    opacity: 255,
    fontSize: 12,
    textColour: 'ffffff',
    textAlign: 'left',
    clipCorner: false,
    text: '',
  }
  return {
    nodes: [screen, ...objects.map((o, i) => ({ ...screen, parent: 0, ...o, index: i + 1 }))],
  }
}

const label = (text: string, x1: number, y1: number, x2: number, y2: number) =>
  ({ kind: 'label', text, x1, y1, x2, y2 }) as const

const find = (tree: ScreenTree) => Object.fromEntries(findGuideBoxes(tree, notes))

describe('findGuideBoxes', () => {
  it('finds every anchored Free Play note on the sample page', () => {
    const boxes = findGuideBoxes(demoTree(), notes)
    expect([...boxes.keys()]).toEqual(notes.filter((n) => n.anchor).map((n) => n.id))
    // The badge's border box, not just its text.
    expect(boxes.get('mode')).toEqual({ x: 4, y: 3, width: 85, height: 17 })
    // The name beside the number.
    expect(boxes.get('sound')).toEqual({ x: 100, y: 3, width: 235, height: 17 })
    // Caption, arc and value.
    expect(boxes.get('filter')).toEqual({ x: 176, y: 22, width: 36, height: 61 })
    expect(boxes.get('volume')).toEqual({ x: 340, y: 24, width: 83, height: 73 })
  })

  it('finds every Drum Looper note on its sample page', () => {
    const tree = drumLooperTree()
    const drums = GUIDE_NOTES['drum-looper']
    const boxes = findGuideBoxes(tree, drums)
    expect([...boxes.keys()]).toEqual(drums.map((n) => n.id))
    // All seven names, then everything to their right.
    expect(boxes.get('voices')).toEqual({ x: 2, y: 24, width: 47, height: 118 })
    expect(boxes.get('pattern')).toEqual({ x: 49, y: 24, width: 379, height: 118 })
    // The number and its unit, which the device draws as two labels.
    expect(boxes.get('tempo')).toEqual({ x: 232, y: 2, width: 76, height: 18 })
  })

  it('finds every placed Beat & Sampler note on its sample page', () => {
    const sampler = GUIDE_NOTES['beat-sampler']
    const boxes = findGuideBoxes(beatSamplerTree(), sampler)
    expect([...boxes.keys()]).toEqual(['kit', 'chosen', 'patch', 'load'])
    expect(boxes.get('patch')).toEqual({ x: 110, y: 124, width: 156, height: 16 })
  })

  it('finds every Sequencer note on its sample page', () => {
    const sequencer = GUIDE_NOTES.sequencer
    const boxes = findGuideBoxes(sequencerTree(), sequencer)
    expect([...boxes.keys()]).toEqual(sequencer.map((n) => n.id))
    // The badge, not just its word.
    expect(boxes.get('transport')).toEqual({ x: 5, y: 1, width: 74, height: 19 })
  })

  it('finds every placed Turntable note on its sample page', () => {
    const boxes = findGuideBoxes(turntableTree(), GUIDE_NOTES.turntable)
    expect([...boxes.keys()]).toEqual(['file', 'browse', 'position', 'pitch', 'platter'])
  })

  it('places every MIDI note but the one about moving around', () => {
    const tree = midiTree()
    expect(tree.nodes.length).toBeGreaterThan(0)
    const boxes = findGuideBoxes(tree, GUIDE_NOTES.midi)
    expect([...boxes.keys()]).toEqual(['bluetooth', 'usb', 'channel', 'rows', 'discs'])
  })

  it('finds every Settings note on its sample page', () => {
    const settings = GUIDE_NOTES.settings
    const boxes = findGuideBoxes(settingsTree(), settings)
    expect([...boxes.keys()]).toEqual(settings.map((n) => n.id))
    // The whole row, not just its name.
    expect(boxes.get('led')).toEqual({ x: 4, y: 40, width: 420, height: 20 })
  })

  it('leaves out a note whose label is missing, and keeps the rest', () => {
    const tree = treeOf(label('RES', 10, 10, 40, 20))
    expect(find(tree)).toEqual({ resonance: { x: 10, y: 10, width: 31, height: 11 } })
  })

  it('follows the badge as the disc mode changes', () => {
    for (const mode of ['FREE PLAY', 'STRUM', 'ARP']) {
      expect(find(treeOf(label(mode, 0, 0, 50, 10))).mode).toBeDefined()
    }
    // The mode menu's row and a longer word are not the badge.
    expect(
      find(treeOf(label('Free Play', 0, 0, 50, 10), label('ARPEGGIO', 0, 20, 50, 30))),
    ).toEqual({})
  })

  it('never reaches a note with no anchor', () => {
    const bare: GuideNote[] = [{ id: 'nowhere' }]
    expect(findGuideBoxes(demoTree(), bare).size).toBe(0)
  })

  it('copes with an empty tree', () => {
    expect(find({ nodes: [] })).toEqual({})
  })

  it('ignores labels that don’t show', () => {
    const hidden = treeOf(
      { ...label('FILT', 10, 10, 40, 20), opacity: 0 },
      label('RES', -500, 10, -400, 20),
      label('ENV', 10, 10, 9, 9),
      { kind: 'object', x1: 0, y1: 0, x2: 20, y2: 20, opacity: 0 },
      { ...label('KBD', 0, 0, 10, 10), parent: 4 },
      // Text on something that isn't a label.
      { kind: 'object', text: 'MOD' },
    )
    expect(find(hidden)).toEqual({})
  })

  it('keeps a huge label inside the screen', () => {
    const tree = treeOf(label('FILT', -32767, -32767, 32767, 32767))
    expect(find(tree).filter).toEqual({ x: 0, y: 0, width: SCREEN_WIDTH, height: SCREEN_HEIGHT })
  })

  it('gives up on parents that are missing or loop, rather than hanging', () => {
    const tree = treeOf(
      { ...label('FILT', 0, 0, 10, 10), parent: 99 },
      { ...label('RES', 0, 0, 10, 10), parent: 2 },
      { ...label('ENV', 0, 0, 10, 10), parent: 4 },
      { kind: 'object', parent: 3 },
    )
    expect(find(tree)).toEqual({})
  })

  it('takes the first of two labels with the same text', () => {
    const tree = treeOf(label('FILT', 0, 0, 10, 10), label('FILT', 100, 100, 110, 110))
    expect(find(tree).filter?.x).toBe(0)
  })
})
