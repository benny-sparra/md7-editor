import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { crc32 } from '@/lib/sysex/encoding'
import { createFakeMd7, type FakeMd7 } from '@/lib/sysex/fake-md7'
import { connectMd7, type Md7Session } from '@/lib/sysex/session'
import { createScreenMirror, type Area } from './mirror'
import { demoTree, drumLooperTree } from './demo'
import type { ScreenState } from './state'
import { SCREEN_HEIGHT, SCREEN_WIDTH, screenTexts, type ScreenTree } from './tree'

/** A picture with stripes, so tiles differ. */
const picture = (shift = 0) =>
  Uint16Array.from({ length: SCREEN_WIDTH * SCREEN_HEIGHT }, (_, i) =>
    (Math.floor(i / SCREEN_WIDTH) + shift) % 8 < 4 ? 0x001f : 0xf800,
  )

let fake: FakeMd7
let session: Md7Session

async function settle(ms = 50) {
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(async () => {
  vi.useFakeTimers()
  fake = createFakeMd7({ capabilities: 0b11000 })
  fake.showScreen({ mode: 0, page: 1, row: 0x7f, text: 'FREE PLAY\nDemo Patch', pixels: picture() })
  const opening = connectMd7(fake.transport)
  await settle()
  session = await opening
})

afterEach(() => {
  session.close()
  vi.useRealTimers()
})

const commands = () => fake.requests.map((request) => request.command)

function start(clock = { now: 0 }) {
  const states: ScreenState[] = []
  const draws: Area[] = []
  const lost = vi.fn()
  const mirror = createScreenMirror(session, {
    onDraw: (area) => draws.push(area),
    onState: (state) => states.push(state),
    onLost: lost,
    now: () => clock.now,
  })
  return { mirror, states, draws, lost, started: mirror.start() }
}

describe('createScreenMirror', () => {
  it('subscribes to what HELLO offered and fills the whole screen', async () => {
    const clock = { now: 1000 }
    const { mirror, states, draws, started } = start(clock)
    clock.now = 1620
    await settle()
    await started
    expect(fake.requests.find((r) => r.command === 'screenSubscribe')?.data).toEqual({
      state: true,
      tiles: true,
    })
    expect(states.at(-1)).toMatchObject({
      mode: 'free-play',
      page: 'main',
      lines: ['FREE PLAY', 'Demo Patch'],
    })
    expect(mirror.whole).toBe(true)
    expect([...mirror.pixels]).toEqual([...picture()])
    expect(draws.length).toBe(mirror.stats.tiles)
    expect(mirror.stats).toMatchObject({ gaps: 0, badCrc: 0, resubscribes: 0, wholeMs: 620 })
  })

  it('keeps the MD-7 listening with a PING every second', async () => {
    const { started } = start()
    await settle()
    await started
    await settle(3500)
    expect(commands().filter((c) => c === 'ping').length).toBeGreaterThanOrEqual(3)
  })

  it('asks for a whole frame when a frame number is skipped', async () => {
    const { mirror, started } = start()
    await settle()
    await started
    let lost = false
    fake.loseTile = () => (lost ? false : (lost = true))
    fake.showScreen({ pixels: picture(2) })
    await settle()
    expect(mirror.stats.gaps).toBe(1)
    expect(mirror.stats.resubscribes).toBe(1)
    expect(commands().filter((c) => c === 'screenSubscribe')).toHaveLength(2)
    // The whole frame it asked for heals the lost tile.
    expect([...mirror.pixels]).toEqual([...picture(2)])
    expect(mirror.whole).toBe(true)
  })

  it('asks for a whole frame when a tile fails its CRC, and leaves the picture alone', async () => {
    const { mirror, started } = start()
    await settle()
    await started
    const before = [...mirror.pixels]
    const pixels = Uint8Array.from([1, 0xe0, 0x07, 0x00])
    fake.notify('screenTile', {
      frame: mirror.stats.tiles,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      format: 'runs',
      pixels,
      crc: crc32(pixels) ^ 1,
    })
    await settle(5)
    expect(mirror.stats.badCrc).toBe(1)
    expect(mirror.stats.resubscribes).toBe(1)
    expect([...mirror.pixels].slice(0, 1)).toEqual(before.slice(0, 1))
  })

  it('counts a tile it can’t draw without asking again', async () => {
    const { mirror, started } = start()
    await settle()
    await started
    const pixels = Uint8Array.from([1, 0, 0, 0x05])
    fake.notify('screenTile', {
      frame: mirror.stats.tiles,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      format: 'runs',
      pixels,
      crc: crc32(pixels),
    })
    await settle()
    expect(mirror.stats).toMatchObject({ undecodable: 1, resubscribes: 0 })
  })

  it('asks for text alone when the MD-7 has no tiles', async () => {
    session.close()
    fake = createFakeMd7({ capabilities: 0b01000 })
    const opening = connectMd7(fake.transport)
    await settle()
    session = await opening
    const { mirror, states, started } = start()
    await settle()
    await started
    expect(mirror.tiles).toBe(false)
    expect(fake.requests.find((r) => r.command === 'screenSubscribe')?.data).toEqual({
      state: true,
      tiles: false,
    })
    expect(states).toHaveLength(1)
    expect(mirror.stats.tiles).toBe(0)
  })

  it('does nothing when the MD-7 offers no screen', async () => {
    session.close()
    fake = createFakeMd7({ capabilities: 0b111 })
    const opening = connectMd7(fake.transport)
    await settle()
    session = await opening
    const { started } = start()
    await settle()
    await started
    expect(commands()).not.toContain('screenSubscribe')
  })

  it('unsubscribes when stopped, and ignores what still arrives', async () => {
    const { mirror, states, started } = start()
    await settle()
    await started
    const stopping = mirror.stop()
    await settle()
    await stopping
    expect(fake.screenFlags).toEqual({ state: false, tiles: false })
    fake.notify('screenState', { mode: 2, page: 6, row: 0x7f, text: 'LOOPER' })
    await settle()
    expect(states.at(-1)?.mode).toBe('free-play')
    await mirror.stop()
  })

  it('says when the MD-7 goes away', async () => {
    const { lost, started } = start()
    await settle()
    await started
    fake.unplug()
    await settle()
    expect(lost).toHaveBeenCalledOnce()
  })
})

describe('createScreenMirror, asking for objects', () => {
  async function open(screenObjects: boolean) {
    session.close()
    fake = createFakeMd7({ capabilities: 0b11000, screenObjects })
    fake.showScreen({ pixels: picture(), tree: demoTree() })
    const opening = connectMd7(fake.transport)
    await settle()
    session = await opening
    const trees: ScreenTree[] = []
    const onPixels = vi.fn()
    const mirror = createScreenMirror(session, {
      objects: true,
      onTree: (tree) => trees.push(tree),
      onPixels,
      now: () => 0,
    })
    const started = mirror.start()
    await settle()
    await started
    return { mirror, trees, onPixels }
  }
  const subscribes = () => commands().filter((command) => command === 'screenSubscribe').length

  it('gives the whole screen, then each change', async () => {
    const { mirror, trees, onPixels } = await open(true)
    expect(mirror.whole).toBe(true)
    expect(trees.map(screenTexts)).toEqual([screenTexts(demoTree())])
    const whole = mirror.stats.bytes
    const tree = demoTree()
    tree.nodes.find((node) => node.kind === 'label')!.text = 'New name'
    fake.showScreen({ tree })
    await settle()
    expect(trees).toHaveLength(2)
    expect(screenTexts(trees[1])).toContain('New name')
    expect(mirror.stats.bytes - whole).toBeLessThan(60)
    expect(onPixels).not.toHaveBeenCalled()
    expect(subscribes()).toBe(1)
  })

  it('comes back by itself when the display board restarts and forgets it', async () => {
    const { mirror, trees } = await open(true)
    fake.restartDisplay()
    fake.showScreen({ tree: drumLooperTree() })
    await settle(4000)
    expect(screenTexts(trees.at(-1)!)).toEqual(screenTexts(demoTree()))
    await settle(1200)
    expect(screenTexts(trees.at(-1)!)).toEqual(screenTexts(drumLooperTree()))
    expect(fake.screenFlags).toEqual({ state: true, tiles: true, objects: true })
    // Nothing was lost on the way, so it doesn't count as a fault.
    expect(mirror.stats).toMatchObject({ resubscribes: 0, gaps: 0 })
  })

  it('doesn’t ask again while the screen keeps changing, nor once stopped', async () => {
    const { mirror } = await open(true)
    for (let i = 0; i < 4; i++) {
      await settle(3000)
      fake.showScreen({ tree: i % 2 ? demoTree() : drumLooperTree() })
    }
    expect(subscribes()).toBe(1)
    await Promise.all([mirror.stop(), settle()])
    const asked = subscribes()
    await settle(20_000)
    expect(subscribes()).toBe(asked)
  })

  it('takes pixels from firmware that refuses objects', async () => {
    const { mirror, trees, onPixels } = await open(false)
    expect(onPixels).toHaveBeenCalledOnce()
    expect(trees).toEqual([])
    expect(fake.screenFlags).toEqual({ state: true, tiles: true })
    expect([...mirror.pixels]).toEqual([...picture()])
    expect(mirror.whole).toBe(true)
  })

  it('starts again when a message is lost, even the first of the new list', async () => {
    const { mirror, trees } = await open(true)
    let losses = 3
    fake.loseTile = () => losses-- > 0
    const count = trees.length
    fake.showScreen({ tree: drumLooperTree() })
    await settle()
    for (let i = 0; i < 4; i++) {
      const tree = drumLooperTree()
      tree.nodes.find((node) => node.kind === 'label')!.text = `Try ${i}`
      fake.showScreen({ tree })
      await settle()
    }
    expect(mirror.stats.resubscribes).toBeGreaterThan(0)
    expect(trees.length).toBeGreaterThan(count)
    expect(screenTexts(trees.at(-1)!)).toContain('Try 3')
  })

  it('falls back to pixels when it can’t read the objects', async () => {
    const { mirror, onPixels } = await open(true)
    const pixels = Uint8Array.from([3, 1, 0, 1, 0, 7])
    fake.notify('screenTile', {
      frame: mirror.stats.tiles,
      x: 0,
      y: 0,
      width: SCREEN_WIDTH,
      height: SCREEN_HEIGHT,
      format: 'objects',
      pixels,
      crc: crc32(pixels),
    })
    await settle()
    expect(onPixels).toHaveBeenCalledOnce()
    expect(mirror.stats.undecodable).toBe(1)
    expect(fake.screenFlags).toEqual({ state: true, tiles: true })
    expect([...mirror.pixels]).toEqual([...picture()])
  })
})
