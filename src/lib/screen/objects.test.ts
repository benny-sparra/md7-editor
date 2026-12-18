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
import { ScreenObjects, encodeObjects } from './objects'
import { rgb565ToRgb, rgbToRgb565 } from './tile'
import type { ScreenNode, ScreenTree } from './tree'

const trees = {
  demoTree,
  drumLooperTree,
  beatSamplerTree,
  sequencerTree,
  turntableTree,
  midiTree,
  settingsTree,
}

/** A colour as RGB565 leaves it. */
const round = (colour: string) =>
  rgb565ToRgb(
    rgbToRgb565(
      ...([0, 2, 4].map((i) => Number.parseInt(colour.slice(i, i + 2), 16)) as [
        number,
        number,
        number,
      ]),
    ),
  )
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('')

/** What shows of a node: an invisible background's colour doesn't travel. */
function seen(node: ScreenNode) {
  const { line, arc, bar } = node
  return {
    kind: node.kind,
    parent: node.parent,
    box: [node.x1, node.y1, node.x2, node.y2],
    radius: node.radius,
    background: node.backgroundOpacity && [round(node.background), node.backgroundOpacity],
    border: node.borderWidth &&
      node.borderOpacity && [node.borderWidth, round(node.borderColour), node.borderOpacity],
    opacity: node.opacity,
    clip: node.clipCorner,
    label: node.kind === 'label' && [
      node.text,
      node.fontSize,
      round(node.textColour),
      node.textAlign,
    ],
    line: line && { ...line, colour: round(line.colour), expected: line.points.length },
    arc: arc && {
      ...arc,
      indicator: { ...arc.indicator, colour: round(arc.indicator.colour) },
      track: { ...arc.track, colour: round(arc.track.colour) },
    },
    bar: bar && { ...bar, colour: round(bar.colour) },
  }
}

function applyAll(list: ScreenObjects, messages: Uint8Array[]) {
  let tree: ScreenTree | null = null
  for (const message of messages) {
    const result = list.apply(message)
    if (!result.ok) throw new Error(result.error)
    tree = result.tree
  }
  return tree
}

/** A whole-screen message of these records. */
const message = (...records: number[][]) =>
  Uint8Array.from([
    3,
    records.length,
    ...records.flatMap((record, slot) => [slot, record.length, 0, ...record]),
  ])

const BOX = [0, 0, 255, 0, 0, 0, 0, 4, 0, 4, 0]

describe('ScreenObjects', () => {
  it.each(Object.entries(trees))('rebuilds %s', (_, make) => {
    const tree = make()
    const messages = encodeObjects(tree)
    expect(messages.every((m) => m.length <= 423)).toBe(true)
    const back = applyAll(new ScreenObjects(), messages)
    expect(back!.nodes.map(seen)).toEqual(tree.nodes.map(seen))
  })

  it('reads the records the firmware’s own tests write', () => {
    // test/host/test_screen.c in md7_display, with parents that exist here.
    const label = [
      0x29, 0x1f, 0, 0xfb, 0xff, 7, 0, 100, 0, 16, 0, 0x1f, 0x00, 255, 0xe0, 0x07, 2, 1, 0x00, 0xf8,
      128, 0xff, 0x7f, 200, 14, 0xff, 0xff, 0x43, 0x75, 0x74,
    ]
    const line = [
      2, 0, 255, 0, 0, 0, 0, 4, 0, 5, 0, 2, 0xff, 0xff, 255, 1, 0, 0, 1, 0, 0xfe, 0xff, 0x2c, 1,
    ]
    const arc = [
      3, 0, 0, 0, 0, 0, 0, 4, 0, 4, 0, 10, 0, 20, 0, 0, 0, 0x68, 1, 0x87, 0, 3, 1, 0, 255, 4, 2, 0,
      9,
    ]
    const bar = [4, 0, 0, 0, 0, 0, 0, 4, 0, 4, 0, 0xf6, 0xff, 0xce, 0xff, 50, 0, 7, 0, 1]
    const tree = applyAll(new ScreenObjects(), [message(BOX, label, line, arc, bar, [5])])!
    expect(tree.nodes[1]).toMatchObject({
      kind: 'label',
      parent: 0,
      x1: -5,
      y1: 7,
      x2: 94,
      y2: 22,
      clipCorner: true,
      textAlign: 'center',
      background: '0000ff',
      gradient: { colour: '00ff00', direction: 'down' },
      borderWidth: 1,
      borderColour: 'ff0000',
      borderOpacity: 128,
      radius: 0x7fff,
      opacity: 200,
      fontSize: 14,
      textColour: 'ffffff',
      text: 'Cut',
    })
    expect(tree.nodes[2].line).toMatchObject({
      width: 2,
      opacity: 255,
      rounded: true,
      points: [
        [0, 1],
        [-2, 300],
      ],
    })
    expect(tree.nodes[3].arc).toMatchObject({
      start: 10,
      end: 20,
      backgroundStart: 0,
      backgroundEnd: 360,
      rotation: 135,
      indicator: { width: 3, opacity: 255 },
      track: { width: 4, opacity: 9 },
    })
    expect(tree.nodes[4].bar).toMatchObject({ value: -10, min: -50, max: 50, symmetrical: true })
    // Hidden: it keeps its number and draws nothing.
    expect(tree.nodes[5]).toMatchObject({ index: 5, kind: 'object', backgroundOpacity: 0 })
  })

  it('sends only what changed, and moves the children of a box that moved', () => {
    const before = drumLooperTree()
    const list = new ScreenObjects()
    applyAll(list, encodeObjects(before))
    expect(encodeObjects(before, before)).toEqual([])

    const label = before.nodes.findIndex((node) => node.kind === 'label')
    const after = { nodes: before.nodes.map((n) => (n.index === label ? { ...n, text: 'X' } : n)) }
    const change = encodeObjects(after, before)
    expect(change).toHaveLength(1)
    expect(change[0].length).toBeLessThan(40)
    expect(applyAll(list, change)!.nodes[label].text).toBe('X')

    // Fewer objects: what is past the end goes.
    const fewer = { nodes: after.nodes.slice(0, 3) }
    expect(applyAll(list, encodeObjects(fewer, after))!.nodes).toHaveLength(3)

    const child = [...BOX]
    child[2] = 0
    applyAll(list, [message(BOX, child)])
    const moved = [...BOX]
    moved[3] = 9
    const tree = applyAll(list, [Uint8Array.from([2, 2, 0, moved.length, 0, ...moved])])!
    expect(tree.nodes.map((n) => n.x1)).toEqual([9, 9])
  })

  it('takes no change until it has the whole list', () => {
    const list = new ScreenObjects()
    const change = Uint8Array.from([2, 1, 0, BOX.length, 0, ...BOX])
    expect(list.apply(change)).toEqual({ ok: false, error: 'unsynced' })
    expect(list.apply(message(BOX)).ok).toBe(true)
    expect(list.apply(change).ok).toBe(true)
    list.lose()
    expect(list.apply(change)).toEqual({ ok: false, error: 'unsynced' })
  })

  it.each<[string, Uint8Array]>([
    ['nothing at all', Uint8Array.from([])],
    ['no slot count', Uint8Array.from([3])],
    ['too many slots', Uint8Array.from([3, 255])],
    ['a slot never sent', Uint8Array.from([3, 1])],
    ['a slot past the count', Uint8Array.from([3, 1, 1, 1, 0, 5])],
    ['a record longer than the message', Uint8Array.from([3, 1, 0, 255, 255, 5])],
    ['half a record header', Uint8Array.from([3, 1, 0, 1])],
    ['an empty record', message([])],
    ['an unknown kind', message([6, ...BOX.slice(1)])],
    ['a record cut short', message(BOX.slice(0, 8))],
    ['bytes left over', message([...BOX, 0])],
    ['bytes after a hidden object', message([5, 0])],
    ['an object inside itself', message([0, 0, 0, ...BOX.slice(3)])],
    ['a parent that comes later', message([0, 0, 1, ...BOX.slice(3)], BOX)],
    ['a hidden parent', message([5], [0, 0, 0, ...BOX.slice(3)])],
    ['a style that runs out', message([0, 31, ...BOX.slice(2), 1, 2])],
    ['half a point', message([2, 0, ...BOX.slice(2), 1, 0, 0, 255, 0, 1, 0, 1])],
    ['an arc cut short', message([3, ...BOX.slice(1), 1, 0])],
  ])('refuses %s', (_, data) => {
    const list = new ScreenObjects()
    expect(list.apply(data)).toEqual({ ok: false, error: 'undecodable' })
    // And takes nothing more until the MD-7 starts again.
    expect(list.apply(message(BOX)).ok).toBe(true)
  })

  it('survives random damage', () => {
    const good = encodeObjects(demoTree())
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 0x7fffffff) % n
    const list = new ScreenObjects()
    for (let i = 0; i < 3000; i++) {
      const data = good[random(good.length)].slice()
      for (let k = random(4); k >= 0; k--) data[random(data.length)] = random(256)
      const result = list.apply(data.subarray(0, random(8) ? data.length : random(data.length)))
      const nodes = result.ok ? (result.tree?.nodes ?? []) : []
      expect(nodes.every((node, at) => node.index === at && node.parent < at)).toBe(true)
    }
  })
})
