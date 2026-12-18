/**
 * The screen as objects instead of pixels (`SCREEN_TILE` format 3): the MD-7 lists what it draws,
 * and the editor draws it with `ScreenView`. Objects live in numbered slots, parents first, which
 * is also paint order; a message carries only the slots that changed. Numbers are little-endian
 * and colours RGB565.
 *
 * Message: flags (1 start again, 2 draw now), how many slots there are, then per changed slot its
 * number, `u16` length and record. Record: kind (bits 0–2), clip (bit 3) and text align (bits
 * 4–5); style bits; parent slot (255 none); `s16` x, y from the parent's corner; `u16` width,
 * height; then whatever the style bits name, in order, and what the kind needs (`readObject`).
 *
 * Every byte is untrusted. A record that runs out, has bytes left over or names a kind this editor
 * doesn't know makes the message undecodable, and so does a change that leaves a slot empty or
 * under a parent that isn't there.
 */
import { rgb565ToRgb, rgbToRgb565 } from './tile'
import type { ScreenNode, ScreenTree } from './tree'

const RESET = 1
const COMMIT = 2
const NO_PARENT = 255
const MAX_SLOTS = 254
const HIDDEN = 5
const CLIP = 8

const KINDS = ['object', 'label', 'line', 'arc', 'bar'] as const
const ALIGNS = ['left', 'left', 'center', 'right'] as const
const STYLE = { background: 1, border: 2, radius: 4, opacity: 8, gradient: 16 }

class Undecodable extends Error {}

class Reader {
  at = 0
  private readonly data: Uint8Array

  constructor(data: Uint8Array) {
    this.data = data
  }

  get left() {
    return this.data.length - this.at
  }

  bytes(count: number) {
    if (count > this.left) throw new Undecodable()
    this.at += count
    return this.data.subarray(this.at - count, this.at)
  }

  u8() {
    return this.bytes(1)[0]
  }

  u16() {
    const [low, high] = this.bytes(2)
    return low | (high << 8)
  }

  s16() {
    return (this.u16() << 16) >> 16
  }

  colour() {
    return rgb565ToRgb(this.u16())
      .map((part) => part.toString(16).padStart(2, '0'))
      .join('')
  }

  stroke() {
    return { width: this.u8(), colour: this.colour(), opacity: this.u8() }
  }
}

/** One slot: the node with its position still relative to its parent. `null` is hidden. */
type Slot = ScreenNode | null

function readObject(data: Uint8Array, index: number): Slot {
  const r = new Reader(data)
  const head = r.u8()
  if (head === HIDDEN) {
    if (r.left > 0) throw new Undecodable()
    return null
  }
  const kind = KINDS[head & 7]
  if (!kind) throw new Undecodable()
  const style = r.u8()
  const parent = r.u8()
  if (parent !== NO_PARENT && parent >= index) throw new Undecodable()
  const x1 = r.s16()
  const y1 = r.s16()
  const node: ScreenNode = {
    index,
    parent: parent === NO_PARENT ? -1 : parent,
    kind,
    x1,
    y1,
    x2: x1 + r.u16() - 1,
    y2: y1 + r.u16() - 1,
    radius: 0,
    borderWidth: 0,
    borderColour: '000000',
    borderOpacity: 0,
    background: '000000',
    backgroundOpacity: 0,
    opacity: 255,
    fontSize: 14,
    textColour: 'ffffff',
    textAlign: ALIGNS[(head >> 4) & 3],
    clipCorner: (head & CLIP) !== 0,
    text: '',
  }
  if (style & STYLE.background) {
    node.background = r.colour()
    node.backgroundOpacity = r.u8()
  }
  if (style & STYLE.gradient) {
    const colour = r.colour()
    node.gradient = { colour, direction: r.u8() === 1 ? 'across' : 'down' }
  }
  if (style & STYLE.border) {
    const border = r.stroke()
    node.borderWidth = border.width
    node.borderColour = border.colour
    node.borderOpacity = border.opacity
  }
  if (style & STYLE.radius) node.radius = r.u16()
  if (style & STYLE.opacity) node.opacity = r.u8()

  if (kind === 'label') {
    node.fontSize = Math.min(48, Math.max(8, r.u8()))
    node.textColour = r.colour()
    node.text = new TextDecoder().decode(r.bytes(r.left))
  } else if (kind === 'line') {
    const stroke = r.stroke()
    const rounded = r.u8() === 1
    const points: [number, number][] = []
    while (r.left > 0) points.push([r.s16(), r.s16()])
    node.line = { ...stroke, rounded, points, expected: points.length }
  } else if (kind === 'arc') {
    node.arc = {
      start: r.s16(),
      end: r.s16(),
      backgroundStart: r.s16(),
      backgroundEnd: r.s16(),
      rotation: r.s16(),
      indicator: r.stroke(),
      track: r.stroke(),
    }
  } else if (kind === 'bar') {
    node.bar = {
      value: r.s16(),
      min: r.s16(),
      max: r.s16(),
      colour: r.colour(),
      symmetrical: r.u8() === 1,
    }
  }
  if (r.left > 0) throw new Undecodable()
  return node
}

/** A hidden slot keeps its number in the tree, as a box of no size. */
const hiddenNode = (index: number) =>
  readObject(Uint8Array.from([0, 0, NO_PARENT, 0, 0, 0, 0, 0, 0, 0, 0]), index)!

type ObjectsResult =
  /** Taken in; `tree` is there when it completes a change. */
  | { ok: true; tree: ScreenTree | null }
  /** `unsynced`: a change to a list this editor doesn't have whole. */
  | { ok: false; error: 'undecodable' | 'unsynced' }

/** Keeps the MD-7's list of objects up to date. */
export class ScreenObjects {
  private slots = new Map<number, Slot>()
  private synced = false

  /** A message was lost: nothing more is drawn until the MD-7 starts again. */
  lose() {
    this.synced = false
  }

  apply(data: Uint8Array): ObjectsResult {
    try {
      const r = new Reader(data)
      const flags = r.u8()
      const count = r.u8()
      if (count > MAX_SLOTS) throw new Undecodable()
      if (flags & RESET) {
        this.slots.clear()
        this.synced = true
      }
      if (!this.synced) return { ok: false, error: 'unsynced' }
      while (r.left > 0) {
        const slot = r.u8()
        if (slot >= count) throw new Undecodable()
        this.slots.set(slot, readObject(r.bytes(r.u16()), slot))
      }
      return { ok: true, tree: flags & COMMIT ? this.tree(count) : null }
    } catch (error) {
      if (!(error instanceof Undecodable)) throw error
      this.synced = false
      return { ok: false, error: 'undecodable' }
    }
  }

  private tree(count: number): ScreenTree {
    const nodes: ScreenNode[] = []
    for (let i = 0; i < count; i++) {
      const slot = this.slots.get(i)
      if (slot === undefined) throw new Undecodable()
      if (slot === null) {
        nodes.push(hiddenNode(i))
        continue
      }
      const parent = nodes[slot.parent]
      if (slot.parent >= 0 && this.slots.get(slot.parent) === null) throw new Undecodable()
      const x = parent?.x1 ?? 0
      const y = parent?.y1 ?? 0
      nodes.push({ ...slot, x1: slot.x1 + x, y1: slot.y1 + y, x2: slot.x2 + x, y2: slot.y2 + y })
    }
    for (const slot of this.slots.keys()) if (slot >= count) this.slots.delete(slot)
    return { nodes }
  }
}

const rgb565 = (colour: string) =>
  rgbToRgb565(
    Number.parseInt(colour.slice(0, 2), 16),
    Number.parseInt(colour.slice(2, 4), 16),
    Number.parseInt(colour.slice(4, 6), 16),
  )

function writeObject(node: ScreenNode, parent: ScreenNode | undefined): number[] {
  const two = (value: number) => [value & 0xff, (value >> 8) & 0xff]
  const stroke = (s: { width: number; colour: string; opacity: number }) => [
    s.width,
    ...two(rgb565(s.colour)),
    s.opacity,
  ]
  const background = node.backgroundOpacity > 0
  const border = node.borderWidth > 0 && node.borderOpacity > 0
  const align = { left: 0, center: 2, right: 3 }[node.textAlign]
  const out = [
    KINDS.indexOf(node.kind) | (node.clipCorner ? CLIP : 0) | (align << 4),
    (background ? STYLE.background : 0) |
      (border ? STYLE.border : 0) |
      (node.radius > 0 ? STYLE.radius : 0) |
      (node.opacity < 255 ? STYLE.opacity : 0) |
      (background && node.gradient ? STYLE.gradient : 0),
    node.parent < 0 ? NO_PARENT : node.parent,
    ...two(node.x1 - (parent?.x1 ?? 0)),
    ...two(node.y1 - (parent?.y1 ?? 0)),
    ...two(node.x2 - node.x1 + 1),
    ...two(node.y2 - node.y1 + 1),
  ]
  if (background) out.push(...two(rgb565(node.background)), node.backgroundOpacity)
  if (background && node.gradient) {
    out.push(...two(rgb565(node.gradient.colour)), node.gradient.direction === 'across' ? 1 : 2)
  }
  if (border) {
    out.push(
      ...stroke({
        width: node.borderWidth,
        colour: node.borderColour,
        opacity: node.borderOpacity,
      }),
    )
  }
  if (node.radius > 0) out.push(...two(node.radius))
  if (node.opacity < 255) out.push(node.opacity)
  if (node.kind === 'label') {
    out.push(node.fontSize, ...two(rgb565(node.textColour)), ...new TextEncoder().encode(node.text))
  }
  if (node.line) {
    out.push(
      ...stroke(node.line),
      node.line.rounded ? 1 : 0,
      ...node.line.points.flat().flatMap(two),
    )
  }
  if (node.arc) {
    const { start, end, backgroundStart, backgroundEnd, rotation, indicator, track } = node.arc
    out.push(...[start, end, backgroundStart, backgroundEnd, rotation].flatMap(two))
    out.push(...stroke(indicator), ...stroke(track))
  }
  if (node.bar) {
    const { value, min, max, colour, symmetrical } = node.bar
    out.push(...[value, min, max, rgb565(colour)].flatMap(two), symmetrical ? 1 : 0)
  }
  return out
}

/**
 * The messages that take a host from `before` to `tree`, for the fake MD-7 and tests; without
 * `before`, the whole screen. `max` is the room for data in one message.
 */
export function encodeObjects(tree: ScreenTree, before?: ScreenTree, max = 423): Uint8Array[] {
  const records = (of: ScreenTree) =>
    of.nodes.map((node) => writeObject(node, of.nodes[node.parent]))
  const was = before ? records(before).map(String) : []
  const changed = records(tree)
    .map((record, slot) => ({ slot, record }))
    .filter(({ slot, record }) => was[slot] !== String(record))
  if (before && changed.length === 0 && before.nodes.length === tree.nodes.length) return []
  const messages: number[][] = [[0, tree.nodes.length]]
  for (const { slot, record } of changed) {
    let last = messages[messages.length - 1]
    if (last.length + 3 + record.length > max) {
      last = [0, tree.nodes.length]
      messages.push(last)
    }
    last.push(slot, record.length & 0xff, record.length >> 8, ...record)
  }
  if (!before) messages[0][0] |= RESET
  messages[messages.length - 1][0] |= COMMIT
  return messages.map((message) => Uint8Array.from(message))
}
