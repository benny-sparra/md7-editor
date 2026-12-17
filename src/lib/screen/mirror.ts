/**
 * The screen mirror over SysEx (sysex-sync.md §7, spec §7): subscribes to the MD-7's screen state
 * and tiles, keeps a copy of the 428 × 142 screen, and heals itself. A skipped frame number or a
 * tile that fails its CRC means something was lost, so it subscribes again with tiles on, which
 * makes the MD-7 send a whole frame.
 *
 * It asks only for what `HELLO` offered (bit 3 state, bit 4 tiles). The session sends `PING` every
 * second while a subscription is open, since Board C stops the stream after 3 s of silence.
 */
import type { SessionEvent } from '@/lib/sysex/session'
import { parseScreenState, type ScreenState } from './state'
import { decodeTile, type Tile, type TileErrorCode } from './tile'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from './tree'

/** What the mirror needs of `Md7Session`. */
export interface MirrorSession {
  readonly device: { capabilities: { screenState: boolean; screenTiles: boolean } }
  screenSubscribe(flags: { state: boolean; tiles: boolean }): Promise<void>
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
  onState?: (state: ScreenState) => void
  /** The session went away. */
  onLost?: () => void
  now?: () => number
}

export interface ScreenMirror {
  readonly state: boolean
  readonly tiles: boolean
  /** The screen as RGB565, row by row. */
  readonly pixels: Uint16Array
  /** True once every pixel has arrived since the latest whole-frame request. */
  readonly whole: boolean
  readonly stats: Readonly<MirrorStats>
  start(): Promise<void>
  /** Unsubscribes. Safe to call twice; never throws. */
  stop(): Promise<void>
}

const FRAME_MOD = 1 << 14
const AREA = SCREEN_WIDTH * SCREEN_HEIGHT

export function createScreenMirror(
  session: MirrorSession,
  { onDraw, onState, onLost, now = () => performance.now() }: MirrorCallbacks = {},
): ScreenMirror {
  const { screenState: state, screenTiles: tiles } = session.device.capabilities
  const pixels = new Uint16Array(AREA)
  const covered = new Uint8Array(AREA)
  let coveredCount = 0
  let askedAt = 0
  /** The next frame number expected, or `null` until a tile sets it. */
  let expected: number | null = null
  let healing = false
  let running = false
  let detach = () => {}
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
    await session.screenSubscribe({ state, tiles })
  }

  /** Asks for a whole frame, once at a time. */
  const heal = () => {
    if (healing || !running) return
    healing = true
    stats.resubscribes++
    void subscribe()
      .catch(() => undefined)
      .finally(() => {
        healing = false
        expected = null
      })
  }

  const fail = (error: TileErrorCode) => {
    if (error === 'bad-crc') {
      stats.badCrc++
      heal()
    } else {
      stats.undecodable++
    }
  }

  const tile = (data: Tile) => {
    stats.tiles++
    stats.bytes += data.pixels.length
    const skipped = expected !== null && data.frame !== expected
    expected = (data.frame + 1) % FRAME_MOD
    if (skipped && !healing) {
      stats.gaps++
      heal()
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
    if (event.type === 'screenTile') tile(event)
    else if (event.type === 'screenState') onState?.(parseScreenState(event))
    else if (event.type === 'disconnected') {
      running = false
      onLost?.()
    }
  }

  return {
    state,
    tiles,
    pixels,
    get whole() {
      return coveredCount === AREA
    },
    stats,
    async start() {
      if (running || !(state || tiles)) return
      running = true
      expected = null
      detach = session.on(listen)
      try {
        await subscribe()
      } catch (error) {
        running = false
        detach()
        throw error
      }
    },
    async stop() {
      if (!running) return
      running = false
      detach()
      await session.screenSubscribe({ state: false, tiles: false }).catch(() => undefined)
    },
  }
}
