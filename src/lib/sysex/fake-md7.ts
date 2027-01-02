/**
 * A fake MD-7 for tests: it answers `HELLO`, `PING`, the parameter commands and the card commands
 * over a card held in memory, following the spec's repeat, sync and write rules, and can lose or delay messages,
 * cancel and unplug. It runs on timers, so fake timers drive it.
 *
 * It doesn't hash: `fakeSha` stands in for SHA-256, which a test can't await under fake timers.
 */
import {
  LOOPER,
  LOOPER_PARAMS,
  PAGE_LOOPER,
  SETTINGS_PARAMS,
  SOUND_PARAMS,
} from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
import { crc32 } from '@/lib/sysex/encoding'
import { encodeObjects } from '@/lib/screen/objects'
import { encodeRuns } from '@/lib/screen/tile'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from '@/lib/screen/tree'
import {
  DUMP_DONE,
  MAX_CHUNK,
  MAX_MESSAGE,
  decodeRequest,
  encodeErrorReply,
  encodeNotice,
  encodeReply,
  COMMANDS,
  type CommandName,
  type DecodedRequest,
  type ErrorStatus,
  type NoticeData,
  type NoticeName,
  type ScreenFlags,
} from '@/lib/sysex/protocol'
import type { SysexTransport } from '@/lib/sysex/transport'

type Request = Extract<DecodedRequest, { ok: true }>

/** A stand-in digest: 32 bytes that change with the contents. */
export function fakeSha(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(32)
  data.forEach((byte, i) => (out[i % 32] = (out[i % 32] * 31 + byte + 1) % 256))
  out[31] ^= data.length % 256
  return out
}

export interface FakeMd7Options {
  files?: Record<string, Uint8Array>
  /** Whether it can send its screen as objects; firmware before that refuses. */
  screenObjects?: boolean
  /** Card read and write by default; add 4 for parameters, 8 and 16 for screen state and tiles, 32 for parameter pages 2 and 3, 64 for `patches.txt` and 128 for playing edits from memory. */
  capabilities?: number
  /** Whether it has the Drum Looper's parameter page, which no capability tells. */
  looperPage?: boolean
  /** Whether that page has swing, which came after it. */
  looperSwing?: boolean
  maxChunk?: number
  /** Most entries in one `LIST` page. */
  pageSize?: number
  delayMs?: number
  /** The digest `HASH` answers and `WRITE_END` checks; `fakeSha` by default. */
  hash?: (data: Uint8Array) => Uint8Array
  /**
   * Refuses what the firmware refuses (spec §6.4): writes outside the root and `SETS/`, `.part`
   * names, paths over 63 characters, and `DELETE` or `RENAME` of anything but a file.
   */
  strict?: boolean
}

export interface FakeMd7 {
  readonly transport: SysexTransport
  readonly files: Map<string, Uint8Array>
  /** Every request received, in order, resends included. */
  readonly requests: Request[]
  readonly syncing: boolean
  /** The edited patch it plays from memory. */
  readonly livePatch: { patch: number; text: string } | null
  /** The MD-7's parameter values, by name (`filterCutoff`, `usbAudio` and so on). */
  readonly params: Map<string, number>
  /** Return `true` for a parameter the MD-7 won't change just now, such as octave. */
  refusesParam: (name: string) => boolean
  /** Called after a value changes, from the host or on the MD-7. */
  onParamChange: () => void
  /** A control turned on the MD-7: sends `PARAM_CHANGED` once a host has asked for parameters. */
  turn(name: string, value: number): void
  /** Return `true` to lose a request before the device sees it. */
  loseRequest: (request: Request) => boolean
  /** Return `true` to lose the reply to a request the device has acted on. */
  loseReply: (request: Request) => boolean
  /** Return bytes to answer in the device's place, or `undefined` to answer normally. */
  answer: (request: Request) => Uint8Array | undefined
  /** A key pressed during a sync; `notify: false` loses the notice. */
  cancel(options?: { notify: boolean }): void
  notify<N extends NoticeName>(notice: N, data: NoticeData<N>): void
  /** What the host has subscribed to of the screen. */
  readonly screenFlags: ScreenFlags
  /** Called after each `SCREEN_SUBSCRIBE` it accepts. */
  onScreenSubscribe: (flags: ScreenFlags) => void
  /** Switches mode when the host asks, or says why not. Unset, as on older firmware: refused. */
  onModeSet: ((mode: number) => ErrorStatus | void) | null
  /**
   * Changes the screen (RGB565, 428 × 142) and its state, sending whatever the host subscribed
   * to: the state, and the picture as tiles of at most 128 × 16, as the firmware sends them.
   */
  showScreen(screen: Partial<FakeScreen>): void
  /** Return `true` to lose a tile, as a dropped piece on the MD-7's UART would. */
  loseTile: (frame: number) => boolean
  /** Board A restarts alone: it forgets what the host subscribed to, and says nothing. */
  restartDisplay(): void
  /** Sends raw bytes to the host. */
  inject(bytes: Uint8Array): void
  unplug(): void
}

export interface FakeScreen {
  mode: number
  page: number
  row: number
  text: string
  pixels: Uint16Array
  /** What the screen draws, sent instead of `pixels` to a host that asks for objects. */
  tree: ScreenTree
}

/** The most values the firmware puts in one `PARAM_DUMP` reply. */
const DUMP_ENTRIES = 40

/** The largest tile the firmware sends. */
const TILE_WIDTH = 128
const TILE_HEIGHT = 16

/** Format 2 tiles covering `area`, split until each fits one message. */
function* screenTiles(
  pixels: Uint16Array,
  area: { x: number; y: number; width: number; height: number },
): Generator<{ x: number; y: number; width: number; height: number; data: Uint8Array }> {
  const { x, y, width, height } = area
  const cut = new Uint16Array(width * height)
  for (let row = 0; row < height; row++) {
    const start = (y + row) * SCREEN_WIDTH + x
    cut.set(pixels.subarray(start, start + width), row * width)
  }
  const data = encodeRuns(cut, width)
  if (data.length <= MAX_MESSAGE / 2 || width < 4) {
    yield { ...area, data }
    return
  }
  const half = width >> 1
  yield* screenTiles(pixels, { x, y, width: half, height })
  yield* screenTiles(pixels, { x: x + half, y, width: width - half, height })
}

class Refused extends Error {
  readonly status: ErrorStatus

  constructor(status: ErrorStatus) {
    super(status)
    this.status = status
  }
}

const refuse = (status: ErrorStatus): never => {
  throw new Refused(status)
}

export function createFakeMd7(options: FakeMd7Options = {}): FakeMd7 {
  const {
    capabilities = 3,
    screenObjects = false,
    looperPage = true,
    looperSwing = true,
    maxChunk = MAX_CHUNK,
    pageSize = 8,
    delayMs = 1,
    hash = fakeSha,
    strict = false,
    files: initial = {},
  } = options
  const files = new Map(Object.entries(initial))
  let listener: ((bytes: Uint8Array) => void) | null = null
  let closed: (() => void) | null = null
  let plugged = true
  let last: { request: string; reply: Uint8Array } | null = null
  let heard = 0
  let syncing = false
  let cancelled = false
  let livePatch: { patch: number; text: string } | null = null
  /** A patch still arriving. */
  let arriving = { patch: 0, total: 0, text: '' }
  const paramDefs = [...SOUND_PARAMS, ...SETTINGS_PARAMS, ...LOOPER_PARAMS].filter(
    (def) => def.address && (looperSwing || def !== LOOPER.swing),
  )
  // USB MIDI is on: the editor reaches the unit over it, so a unit that answers has it on.
  const params = new Map(paramDefs.map((def) => [def.id, def.id === 'usbMidi' ? 1 : def.default]))
  let watching = false
  let screenFlags: ScreenFlags = { state: false, tiles: false }
  let frame = 0
  const screen: FakeScreen = {
    mode: 0,
    page: 1,
    row: 0x7f,
    text: 'FREE PLAY',
    pixels: new Uint16Array(SCREEN_WIDTH * SCREEN_HEIGHT),
    tree: { nodes: [] },
  }
  const sendState = () => {
    const { mode, page, row, text } = screen
    deliver(encodeNotice('screenState', { mode, page, row, text }))
  }
  const sendFrame = () => {
    const whole = { x: 0, y: 0, width: SCREEN_WIDTH, height: SCREEN_HEIGHT }
    for (let y = 0; y < SCREEN_HEIGHT; y += TILE_HEIGHT) {
      for (let x = 0; x < SCREEN_WIDTH; x += TILE_WIDTH) {
        const area = {
          x,
          y,
          width: Math.min(TILE_WIDTH, whole.width - x),
          height: Math.min(TILE_HEIGHT, whole.height - y),
        }
        for (const tile of screenTiles(screen.pixels, area)) {
          const { data, ...at } = tile
          const notice = encodeNotice('screenTile', {
            frame,
            ...at,
            format: 'runs',
            pixels: data,
            crc: crc32(data),
          })
          if (!fake.loseTile(frame)) deliver(notice)
          frame = (frame + 1) % 0x4000
        }
      }
    }
  }
  const sendObjects = (before?: ScreenTree) => {
    for (const data of encodeObjects(screen.tree, before)) {
      const notice = encodeNotice('screenTile', {
        frame,
        x: 0,
        y: 0,
        width: SCREEN_WIDTH,
        height: SCREEN_HEIGHT,
        format: 'objects',
        pixels: data,
        crc: crc32(data),
      })
      if (!fake.loseTile(frame)) deliver(notice)
      frame = (frame + 1) % 0x4000
    }
  }
  /** Firmware from before a page answers `not-found` for it. */
  const hasPage = (page: number) =>
    page === PAGE_LOOPER ? looperPage : page < 2 || (capabilities & 32) !== 0
  const defAt = (page: number, id: number): ParamDef =>
    paramDefs.find(
      (def) => hasPage(page) && def.address!.page === page && def.address!.id === id,
    ) ?? refuse('not-found')
  const paramPage = (page: number) =>
    paramDefs
      .filter((def) => hasPage(page) && def.address!.page === page)
      .sort((a, b) => a.address!.id - b.address!.id)
  const needParams = () => {
    if (!(capabilities & 4)) refuse('unknown-command')
    watching = true
  }
  let write: {
    path: string
    sha256: Uint8Array
    data: Uint8Array
    done: number
    last: string
  } | null = null

  const deliver = (bytes: Uint8Array) => {
    setTimeout(() => {
      if (plugged) listener?.(bytes)
    }, delayMs)
  }
  const endSync = () => {
    syncing = false
    write = null
  }
  const file = (path: string) => files.get(path) ?? refuse('not-found')
  /** What `writable` in the firmware allows: files in the root and in `SETS/`. */
  const mustBeWritable = (path: string) => {
    if (!strict) return
    const parts = path.split('/')
    const inRoot = parts.length === 1 && path.toUpperCase() !== 'SETS'
    const inSets = parts.length === 2 && parts[0].toUpperCase() === 'SETS'
    if (path.length > 63 || path.endsWith('.part') || !(inRoot || inSets)) refuse('invalid-path')
  }
  const mustSync = () => {
    if (cancelled) refuse('cancelled')
    if (!syncing) refuse('not-syncing')
  }

  const list = (dir: string, first: number) => {
    const entries = new Map<string, { kind: 'file' | 'folder'; size: number }>()
    for (const [path, data] of files) {
      if (dir && !path.startsWith(`${dir}/`)) continue
      const [name, ...below] = path.slice(dir ? dir.length + 1 : 0).split('/')
      entries.set(
        name,
        below.length ? { kind: 'folder', size: 0 } : { kind: 'file', size: data.length },
      )
    }
    // A folder that holds nothing doesn't exist as far as this fake knows.
    if (dir && entries.size === 0) refuse('not-found')
    const all = [...entries].map(([name, entry]) => ({ ...entry, name, modified: 0 }))
    return { total: all.length, entries: all.slice(first, first + pageSize) }
  }

  const act = ({ seq, command, data }: Request): Uint8Array => {
    switch (command) {
      case 'hello':
        return encodeReply(seq, command, {
          protocol: 1,
          boardC: [1, 2, 0],
          boardA: [1, 1, 0],
          boardB: null,
          capabilities,
          maxMessage: MAX_MESSAGE,
          maxChunk,
        })
      case 'ping':
        return encodeReply(seq, command, {})
      case 'screenSubscribe': {
        if (!(capabilities & 0x18)) refuse('unknown-command')
        if ((data.state && !(capabilities & 8)) || (data.tiles && !(capabilities & 16))) {
          refuse('not-supported')
        }
        if (data.objects && !screenObjects) refuse('bad-format')
        screenFlags = data
        // After the reply, as the firmware sends it.
        setTimeout(() => {
          if (data.state) sendState()
          if (data.objects) sendObjects()
          else if (data.tiles) sendFrame()
          fake.onScreenSubscribe(data)
        }, 0)
        return encodeReply(seq, command, {})
      }
      case 'modeSet': {
        if (!fake.onModeSet) return refuse('unknown-command')
        const refused = fake.onModeSet(data.mode)
        return refused ? refuse(refused) : encodeReply(seq, command, data)
      }
      case 'paramGet': {
        needParams()
        const def = defAt(data.page, data.id)
        return encodeReply(seq, command, { ...data, value: params.get(def.id)! })
      }
      case 'paramSet': {
        needParams()
        if (syncing) refuse('busy')
        const def = defAt(data.page, data.id)
        if (!fake.refusesParam(def.id)) {
          params.set(def.id, Math.min(def.max, Math.max(def.min, data.value)))
          fake.onParamChange()
        }
        return encodeReply(seq, command, {
          page: data.page,
          id: data.id,
          value: params.get(def.id)!,
        })
      }
      case 'paramDump': {
        needParams()
        const defs = paramPage(data.page).filter((def) => def.address!.id >= data.first)
        if (defs.length === 0) refuse('not-found')
        return encodeReply(seq, command, {
          page: data.page,
          entries: defs
            .slice(0, DUMP_ENTRIES)
            .map((def) => ({ id: def.address!.id, value: params.get(def.id)! })),
          next: defs[DUMP_ENTRIES]?.address!.id ?? DUMP_DONE,
        })
      }
      case 'cardInfo':
        return encodeReply(seq, command, {
          mounted: true,
          totalKib: 1000,
          freeKib: 500,
          serial: 42,
          label: 'MD7',
        })
      case 'list':
        return encodeReply(seq, command, list(data.dir, data.first))
      case 'hash':
        return encodeReply(seq, command, { sha256: hash(file(data.path)) })
      case 'read': {
        const content = file(data.path)
        if (data.offset > content.length || data.length > maxChunk) refuse('bad-format')
        const slice = content.slice(data.offset, data.offset + data.length)
        return encodeReply(seq, command, { offset: data.offset, data: slice })
      }
      case 'writeBegin':
        mustSync()
        mustBeWritable(data.path)
        if (write) refuse('busy')
        write = {
          path: data.path,
          sha256: data.sha256,
          data: new Uint8Array(data.size),
          done: 0,
          last: '',
        }
        return encodeReply(seq, command, {})
      case 'writeChunk': {
        mustSync()
        const open = write ?? refuse('out-of-order')
        const key = `${data.offset}:${data.data.join()}`
        if (key !== open.last) {
          if (data.offset !== open.done) refuse('out-of-order')
          if (data.offset + data.data.length > open.data.length) refuse('bad-format')
          open.data.set(data.data, data.offset)
          open.done += data.data.length
          open.last = key
        }
        return encodeReply(seq, command, { offset: data.offset })
      }
      case 'writeEnd': {
        mustSync()
        const open = write ?? refuse('out-of-order')
        write = null
        if (open.done !== open.data.length || hash(open.data).join() !== open.sha256.join()) {
          refuse('hash-mismatch')
        }
        files.set(open.path, open.data)
        return encodeReply(seq, command, {})
      }
      case 'writeAbort':
        mustSync()
        write = null
        return encodeReply(seq, command, {})
      case 'delete':
        mustSync()
        mustBeWritable(data.path)
        if (!files.delete(data.path)) refuse('not-found')
        return encodeReply(seq, command, {})
      case 'rename': {
        mustSync()
        mustBeWritable(data.from)
        mustBeWritable(data.to)
        const content = file(data.from)
        files.delete(data.from)
        files.set(data.to, content)
        return encodeReply(seq, command, {})
      }
      case 'syncBegin':
        syncing = true
        cancelled = false
        write = null
        return encodeReply(seq, command, {})
      case 'syncEnd':
        if (cancelled) {
          cancelled = false
          refuse('cancelled')
        }
        mustSync()
        endSync()
        livePatch = null
        return encodeReply(seq, command, {})
      case 'patchEdit': {
        if (!(capabilities & 128)) refuse('unknown-command')
        const { patch, total, offset, text } = data
        if (patch > 255 || total > 1024 || offset + text.length > total) refuse('bad-format')
        if (offset === 0) arriving = { patch, total, text: '' }
        else if (
          arriving.patch !== patch ||
          arriving.total !== total ||
          arriving.text.length !== offset
        ) {
          refuse('out-of-order')
        }
        arriving.text += text
        if (arriving.text.length === total) {
          livePatch = total ? { patch, text: arriving.text } : null
        }
        return encodeReply(seq, command, {})
      }
      default:
        return refuse('unknown-command')
    }
  }

  const fake: FakeMd7 = {
    files,
    requests: [],
    get syncing() {
      return syncing
    },
    get livePatch() {
      return livePatch
    },
    params,
    refusesParam: () => false,
    onParamChange: () => undefined,
    turn(name, value) {
      params.set(name, value)
      fake.onParamChange()
      const def = paramDefs.find((each) => each.id === name)
      if (def && watching) {
        deliver(encodeNotice('paramChanged', { ...def.address!, value }))
      }
    },
    loseRequest: () => false,
    loseReply: () => false,
    answer: () => undefined,
    cancel({ notify } = { notify: true }) {
      if (!syncing) return
      endSync()
      cancelled = true
      if (notify) deliver(encodeNotice('syncState', { state: 'cancelled' }))
    },
    notify(notice, data) {
      deliver(encodeNotice(notice, data))
    },
    inject: deliver,
    get screenFlags() {
      return screenFlags
    },
    onScreenSubscribe: () => undefined,
    onModeSet: null,
    showScreen(next) {
      const { pixels: before, tree } = screen
      Object.assign(screen, next)
      if (screenFlags.state) sendState()
      if (screenFlags.objects) sendObjects(tree)
      else if (screenFlags.tiles && next.pixels && next.pixels !== before) sendFrame()
    },
    loseTile: () => false,
    restartDisplay() {
      screenFlags = { state: false, tiles: false }
    },
    unplug() {
      plugged = false
      closed?.()
    },
    transport: {
      send(bytes) {
        if (!plugged) throw new Error('unplugged')
        const request = decodeRequest(bytes)
        if (!request.ok) throw new Error(`the host sent a bad request: ${request.error}`)
        fake.requests.push(request)
        if (fake.loseRequest(request)) return
        // A host silent for 3 s is gone.
        if (syncing && Date.now() - heard >= 3000) endSync()
        heard = Date.now()
        const own = fake.answer(request)
        if (own) {
          deliver(own)
          return
        }
        const key = bytes.join()
        let reply: Uint8Array
        if (last?.request === key) {
          reply = last.reply
        } else {
          try {
            reply = act(request)
          } catch (error) {
            if (!(error instanceof Refused)) throw error
            const { code } = COMMANDS[request.command as CommandName]
            reply = encodeErrorReply(request.seq, code, error.status)
          }
          last = { request: key, reply }
        }
        if (!fake.loseReply(request)) deliver(reply)
      },
      subscribe(onMessage, onClose) {
        listener = onMessage
        closed = onClose
        return () => {
          listener = null
          closed = null
        }
      },
    },
  }
  return fake
}
