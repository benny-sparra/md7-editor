/**
 * A fake MD-7 for tests: it answers `HELLO`, `PING`, the parameter commands and the card commands
 * over a card held in memory, following the spec's repeat, sync and write rules, and can lose or delay messages,
 * cancel and unplug. It runs on timers, so fake timers drive it.
 *
 * It doesn't hash: `fakeSha` stands in for SHA-256, which a test can't await under fake timers.
 */
import { SETTINGS_PARAMS, SOUND_PARAMS } from '@/lib/params/definitions'
import type { ParamDef } from '@/lib/params/types'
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
  /** Card read and write by default; add 4 for parameters. */
  capabilities?: number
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
  /** The MD-7's parameter values, by name (`filterCutoff`, `usbAudio` and so on). */
  readonly params: Map<string, number>
  /** Return `true` for a parameter the MD-7 won't change just now, such as octave. */
  refusesParam: (name: string) => boolean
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
  /** Sends raw bytes to the host. */
  inject(bytes: Uint8Array): void
  unplug(): void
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
  const paramDefs = [...SOUND_PARAMS, ...SETTINGS_PARAMS].filter((def) => def.address)
  const params = new Map(paramDefs.map((def) => [def.id, def.default]))
  let watching = false
  const defAt = (page: number, id: number): ParamDef =>
    paramDefs.find((def) => def.address!.page === page && def.address!.id === id) ??
    refuse('not-found')
  const paramPage = (page: number) =>
    paramDefs
      .filter((def) => def.address!.page === page)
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
        }
        return encodeReply(seq, command, {
          page: data.page,
          id: data.id,
          value: params.get(def.id)!,
        })
      }
      case 'paramDump': {
        needParams()
        const defs = paramPage(data.page)
        if (defs.length === 0) refuse('not-found')
        return encodeReply(seq, command, {
          page: data.page,
          entries: defs
            .filter((def) => def.address!.id >= data.first)
            .map((def) => ({ id: def.address!.id, value: params.get(def.id)! })),
          next: DUMP_DONE,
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
        return encodeReply(seq, command, {})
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
    params,
    refusesParam: () => false,
    turn(name, value) {
      params.set(name, value)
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
