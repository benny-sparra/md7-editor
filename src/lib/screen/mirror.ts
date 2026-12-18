/**
 * The screen mirror over SysEx (sysex-sync.md §7, spec §7): subscribes to the MD-7's screen state
 * and tiles, keeps a copy of the 428 × 142 screen, and heals itself. A skipped frame number or a
 * tile that fails its CRC means something was lost, so it subscribes again with tiles on, which
 * makes the MD-7 send a whole frame.
 *
 * With `objects` it first asks for what the MD-7 draws rather than pixels (`objects.ts`), which is
 * far smaller, and draws nothing itself: `onTree` gets each finished change. Firmware that can't do
 * that refuses, and a list this editor can't read ends it; both fall back to pixels.
 *
 * If Board A restarts by itself it forgets the subscription and says nothing more, while USB stays
 * connected. A screen that doesn't change is just as silent, so after `SILENCE_MS` without a notice
 * the mirror subscribes again, which costs little and can't be told from a fresh start.
 *
 * It asks only for what `HELLO` offered (bit 3 state, bit 4 tiles). The session sends `PING` every
 * second while a subscription is open, since Board C stops the stream after 3 s of silence.
 */
import type { ScreenFlags } from '@/lib/sysex/protocol'
import { SessionError, type SessionEvent } from '@/lib/sysex/session'
import { ScreenObjects } from './objects'
import { parseScreenState, type ScreenState } from './state'
import { crcMatches, decodeTile, type Tile, type TileErrorCode } from './tile'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from './tree'

/** What the mirror needs of `Md7Session`. */
export interface MirrorSession {
  readonly device: { capabilities: { screenState: boolean; screenTiles: boolean } }
  screenSubscribe(flags: ScreenFlags): Promise<void>
  on(listener: (event: SessionEvent) => void): () => void
}

export interface MirrorStats {
  tiles: number
  /** Tile bytes, before decoding. */
  bytes: number
  /** Milliseconds from the latest whole-frame request to its first tile, and to a full screen. */
  firstTileMs: number | null
  wholeMs: number | null
  gaps: number
  /** Tiles that failed their CRC. */
  badCrc: number
  /** Tiles that passed their CRC but couldn't be drawn. */
  undecodable: number
  resubscribes: number
}

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export interface MirrorCallbacks {
  /** An area of `pixels` changed. */
  onDraw?: (area: Area) => void
  /** What the screen draws now. Only with `objects`. */
  onTree?: (tree: ScreenTree) => void
  /** Objects turned out not to work, so pixels come instead. */
  onPixels?: () => void
  onState?: (state: ScreenState) => void
  /** The session went away. */
  onLost?: () => void
  now?: () => number
  /** Ask for objects before pixels. */
  objects?: boolean
}

export interface ScreenMirror {
  readonly state: boolean
  readonly tiles: boolean
  /** The screen as RGB565, row by row. */
  readonly pixels: Uint16Array
  /** True once the whole screen has arrived since the latest whole-frame request. */
  readonly whole: boolean
  readonly stats: Readonly<MirrorStats>
  start(): Promise<void>
  /** Unsubscribes. Safe to call twice; never throws. */
  stop(): Promise<void>
}

const FRAME_MOD = 1 << 14
/** How long the screen can say nothing before the mirror asks for it again. */
const SILENCE_MS = 5000
const AREA = SCREEN_WIDTH * SCREEN_HEIGHT

export function createScreenMirror(
  session: MirrorSession,
  {
    onDraw,
    onTree,
    onPixels,
    onState,
    onLost,
    now = () => performance.now(),
    objects: wanted = false,
  }: MirrorCallbacks = {},
): ScreenMirror {
  const { screenState: state, screenTiles: tiles } = session.device.capabilities
  const pixels = new Uint16Array(AREA)
  const covered = new Uint8Array(AREA)
  let coveredCount = 0
  let objects = wanted && tiles
  const list = new ScreenObjects()
  let listed = false
  /** Changes that came before the whole list: one can be on its way when the MD-7 starts again. */
  let strays = 0
  let askedAt = 0
  /** The next frame number expected, or `null` until a tile sets it. */
  let expected: number | null = null
  let healing = false
  let running = false
  let detach = () => {}
  let silence: ReturnType<typeof setTimeout> | undefined
  const stats: MirrorStats = {
    tiles: 0,
    bytes: 0,
    firstTileMs: null,
    wholeMs: null,
    gaps: 0,
    badCrc: 0,
    undecodable: 0,
    resubscribes: 0,
  }

  const subscribe = async () => {
    askedAt = now()
    covered.fill(0)
    coveredCount = 0
    stats.firstTileMs = null
    stats.wholeMs = null
    listed = false
    strays = 0
    list.lose()
    if (objects) {
      try {
        await session.screenSubscribe({ state, tiles, objects })
        return
      } catch (error) {
        if (!(error instanceof SessionError) || error.code !== 'bad-format') throw error
        objects = false
        onPixels?.()
      }
    }
    await session.screenSubscribe({ state, tiles })
  }

  /** Asks for a whole frame, once at a time. */
  const askAgain = () => {
    if (healing || !running) return
    healing = true
    void subscribe()
      .catch(() => undefined)
      .finally(() => {
        healing = false
        expected = null
      })
  }

  /** The same, because something was lost. */
  const heal = () => {
    if (healing || !running) return
    stats.resubscribes++
    askAgain()
  }

  /** Starts the wait for the next notice over. */
  const heard = () => {
    clearTimeout(silence)
    silence = setTimeout(() => {
      askAgain()
      heard()
    }, SILENCE_MS)
  }

  const fail = (error: TileErrorCode) => {
    if (error === 'bad-crc') {
      stats.badCrc++
      heal()
    } else {
      stats.undecodable++
    }
  }

  const objectsMessage = (data: Tile) => {
    // Sent before the MD-7 heard that pixels are wanted after all.
    if (!objects) return
    if (!crcMatches(data)) {
      list.lose()
      fail('bad-crc')
      return
    }
    const result = list.apply(data.pixels)
    if (!result.ok) {
      if (result.error === 'unsynced') {
        if (++strays > 1) heal()
        return
      }
      fail('undecodable')
      objects = false
      onPixels?.()
      heal()
      return
    }
    stats.firstTileMs ??= now() - askedAt
    if (!result.tree) return
    listed = true
    stats.wholeMs ??= now() - askedAt
    onTree?.(result.tree)
  }

  const tile = (data: Tile) => {
    stats.tiles++
    stats.bytes += data.pixels.length
    const skipped = expected !== null && data.frame !== expected
    expected = (data.frame + 1) % FRAME_MOD
    if (skipped && !healing) {
      stats.gaps++
      list.lose()
      heal()
    }
    if (data.format === 'objects') {
      objectsMessage(data)
      return
    }
    const decoded = decodeTile(data)
    if (!decoded.ok) {
      fail(decoded.error)
      return
    }
    const { x, y, width, height } = data
    stats.firstTileMs ??= now() - askedAt
    for (let row = 0; row < height; row++) {
      const start = (y + row) * SCREEN_WIDTH + x
      pixels.set(decoded.pixels.subarray(row * width, (row + 1) * width), start)
      for (let i = start; i < start + width; i++) {
        if (!covered[i]) {
          covered[i] = 1
          coveredCount++
        }
      }
    }
    if (coveredCount === AREA) stats.wholeMs ??= now() - askedAt
    onDraw?.({ x, y, width, height })
  }

  const listen = (event: SessionEvent) => {
    if (!running) return
    if (event.type === 'screenTile') {
      heard()
      tile(event)
    } else if (event.type === 'screenState') {
      heard()
      onState?.(parseScreenState(event))
    } else if (event.type === 'disconnected') {
      running = false
      clearTimeout(silence)
      onLost?.()
    }
  }

  return {
    state,
    tiles,
    pixels,
    get whole() {
      return objects ? listed : coveredCount === AREA
    },
    stats,
    async start() {
      if (running || !(state || tiles)) return
      running = true
      expected = null
      detach = session.on(listen)
      try {
        await subscribe()
        if (running) heard()
      } catch (error) {
        running = false
        detach()
        throw error
      }
    },
    async stop() {
      if (!running) return
      running = false
      clearTimeout(silence)
      detach()
      await session.screenSubscribe({ state: false, tiles: false }).catch(() => undefined)
    },
  }
}
