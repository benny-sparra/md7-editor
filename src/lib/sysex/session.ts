/**
 * A conversation with one MD-7 over SysEx: request and reply matched by `seq`, resends, a window
 * of chunk requests, notices as events, and gating on what `HELLO` says the firmware can do
 * (spec §2, §4, §6).
 *
 * The repeat rule shapes the scheduler. The device recognises a resend only as a repeat of the last
 * request it answered, so anything that changes the card travels alone, and while a resend is
 * unanswered nothing new is sent. Only `READ` and `WRITE_CHUNK` share the window: a read can be
 * asked twice without harm, and `writeFile` recovers its own chunks by their offsets.
 *
 * It lives here rather than in `src/lib/device/`, which holds the app's browser adapters: this is
 * protocol logic, and the only thing it needs from the browser is a `SysexTransport`.
 */
import { EncodeFailure, type EncodeFailureCode } from '@/lib/sysex/encoding'
import {
  DUMP_DONE,
  MAX_CHUNK,
  MAX_MESSAGE,
  PROTOCOL_VERSION,
  decodeMessage,
  encodeRequest,
  type CommandName,
  type ErrorStatus,
  type Message,
  type NoticeData,
  type NoticeName,
  type ReplyData,
  type RequestData,
  type ScreenFlags,
} from '@/lib/sysex/protocol'
import type { SysexTransport } from '@/lib/sysex/transport'

export type SessionErrorCode =
  /** What the device answered; `not-supported` also when `HELLO` ruled the request out. */
  | ErrorStatus
  | EncodeFailureCode
  | 'timeout'
  | 'disconnected'
  | 'closed'
  /** A reply that parses but doesn't answer what was asked. */
  | 'bad-reply'
  | 'aborted'

export class SessionError extends Error {
  readonly code: SessionErrorCode

  constructor(code: SessionErrorCode, options?: ErrorOptions) {
    super(code, options)
    this.name = 'SessionError'
    this.code = code
  }
}

export interface DeviceInfo {
  boardC: ReplyData<'hello'>['boardC']
  boardA: ReplyData<'hello'>['boardA']
  boardB: ReplyData<'hello'>['boardB']
  capabilities: {
    cardRead: boolean
    cardWrite: boolean
    params: boolean
    screenState: boolean
    screenTiles: boolean
    /** Parameter pages 2 (MIDI) and 3 (volumes); older firmware answers `not-found`. */
    paramPages: boolean
    /** Plays the edited patches in the card's `patches.txt`; older firmware ignores the file. */
    patchEdits: boolean
    /** Plays an edited patch from memory, before it's on the card. */
    patchLive: boolean
  }
  maxMessage: number
  /** Raw bytes per chunk that fit both `maxMessage` and the protocol. */
  maxChunk: number
}

export type CardInfo = ReplyData<'cardInfo'>
export type CardFile = ReplyData<'list'>['entries'][number]
type ParamValue = ReplyData<'paramGet'>

export type SessionEvent =
  { [N in NoticeName]: { type: N } & NoticeData<N> }[NoticeName] | { type: 'disconnected' }

export interface SessionOptions {
  /** How long to wait for a reply before resending. */
  timeoutMs?: number
  /** Resends before giving up. */
  retries?: number
  /** Resends for requests the device may take seconds over, such as `HASH` of a large file. */
  slowRetries?: number
  /** Chunk requests in flight at once; more than 4 gains nothing (plan §4.4). */
  window?: number
}

export interface TransferOptions {
  signal?: AbortSignal
  /** Raw bytes done so far. */
  onProgress?: (bytes: number) => void
}

const PING_MS = 1000
const WINDOW = 4
const PIPELINED = new Set<CommandName>(['read', 'writeChunk'])
const SLOW = new Set<CommandName>([
  'cardInfo',
  'list',
  'hash',
  'writeBegin',
  'writeEnd',
  'delete',
  'rename',
  'syncBegin',
  'syncEnd',
])
/** Allowed while a cancel is unacknowledged. */
const AFTER_CANCEL = new Set<CommandName>(['ping', 'syncBegin', 'syncEnd'])

type Capability = keyof DeviceInfo['capabilities']

const READ_COMMANDS: CommandName[] = ['cardInfo', 'list', 'hash', 'read']
const WRITE_COMMANDS: CommandName[] = [
  'writeBegin',
  'writeChunk',
  'writeEnd',
  'writeAbort',
  'delete',
  'rename',
  'syncBegin',
  'syncEnd',
]
const isCard = (command: CommandName) =>
  READ_COMMANDS.includes(command) || WRITE_COMMANDS.includes(command)

/** The capabilities any one of which allows a request. */
function needs<C extends CommandName>(command: C, data: RequestData<C>): Capability[] {
  if (READ_COMMANDS.includes(command)) return ['cardRead']
  if (WRITE_COMMANDS.includes(command)) return ['cardWrite']
  if (command.startsWith('param')) return ['params']
  if (command === 'modeSet') return ['screenState']
  if (command === 'patchEdit') return ['patchLive']
  if (command !== 'screenSubscribe') return []
  const { state, tiles } = data as RequestData<'screenSubscribe'>
  if (tiles) return ['screenTiles']
  return state ? ['screenState'] : ['screenState', 'screenTiles']
}

interface Job {
  command: CommandName
  data: unknown
  resolve: (data: never) => void
  reject: (error: SessionError) => void
}

interface Pending extends Job {
  seq: number
  bytes: Uint8Array
  attempts: number
  /** Timed out while another request was being resent. */
  overdue: boolean
  timer?: ReturnType<typeof setTimeout>
}

type Outcome<T> = { ok: true; data: T } | { ok: false; error: SessionError }

/** A promise that can wait in a queue without counting as an unhandled rejection. */
const outcome = <T>(promise: Promise<T>): Promise<Outcome<T>> =>
  promise.then(
    (data) => ({ ok: true, data }),
    (error: SessionError) => ({ ok: false, error }),
  )

const checkAbort = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new SessionError('aborted')
}

class Md7Session {
  private readonly transport: SysexTransport
  private readonly options: Required<SessionOptions>
  private readonly unsubscribe: () => void
  private readonly listeners = new Set<(event: SessionEvent) => void>()
  private readonly queue: Job[] = []
  private readonly inflight = new Map<number, Pending>()
  private resending: Pending | null = null
  private keepalive: ReturnType<typeof setTimeout> | undefined
  private seq = 0
  private down: 'closed' | 'disconnected' | null = null
  private info: DeviceInfo | null = null
  private syncing = false
  private cancelled = false
  private screen = false
  private ignoredCount = 0

  constructor(transport: SysexTransport, options: SessionOptions) {
    this.transport = transport
    this.options = {
      timeoutMs: 1000,
      retries: 3,
      slowRetries: 30,
      window: WINDOW,
      ...options,
    }
    this.unsubscribe = transport.subscribe(
      (bytes) => this.receive(bytes),
      () => this.shutdown('disconnected'),
    )
  }

  /** Opens a session and says `HELLO`. */
  static async open(transport: SysexTransport, options: SessionOptions): Promise<Md7Session> {
    const session = new Md7Session(transport, options)
    try {
      await session.hello()
    } catch (error) {
      session.close()
      throw error
    }
    return session
  }

  /** What `HELLO` said. */
  get device(): DeviceInfo {
    if (!this.info) throw new SessionError('closed')
    return this.info
  }

  /** Messages dropped as malformed, or as answering nothing. */
  get ignored(): number {
    return this.ignoredCount
  }

  on(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Ends the session. The device drops any open sync after 3 s of silence. */
  close(): void {
    this.shutdown('closed')
  }

  /**
   * Says `HELLO` again: just after power-on the MD-7 can leave out capabilities it gets from its
   * other board.
   */
  async refresh(): Promise<void> {
    await this.hello()
  }

  private async hello(): Promise<void> {
    const reply = await this.request('hello', {
      protocol: PROTOCOL_VERSION,
      maxMessage: MAX_MESSAGE,
    })
    if (reply.protocol !== PROTOCOL_VERSION) throw new SessionError('bad-version')
    const maxMessage = Math.min(reply.maxMessage, MAX_MESSAGE)
    let maxChunk = Math.min(reply.maxChunk, MAX_CHUNK)
    // A `WRITE_CHUNK` around its data is 7 header, 5 offset, 2 length, 5 CRC and `F7`.
    while (maxChunk > 0 && 20 + maxChunk + Math.ceil(maxChunk / 7) > maxMessage) maxChunk--
    if (maxChunk === 0) throw new SessionError('bad-reply')
    const bit = (n: number) => (reply.capabilities & (1 << n)) !== 0
    this.info = {
      boardC: reply.boardC,
      boardA: reply.boardA,
      boardB: reply.boardB,
      capabilities: {
        cardRead: bit(0),
        cardWrite: bit(1),
        params: bit(2),
        screenState: bit(3),
        screenTiles: bit(4),
        paramPages: bit(5),
        patchEdits: bit(6),
        patchLive: bit(7),
      },
      maxMessage,
      maxChunk,
    }
  }

  cardInfo(): Promise<CardInfo> {
    return this.request('cardInfo', {})
  }

  /** Every entry of a folder (`''` for the root), following the pages. */
  async list(dir: string): Promise<CardFile[]> {
    const entries: CardFile[] = []
    for (;;) {
      const page = await this.request('list', { dir, first: entries.length })
      entries.push(...page.entries)
      if (entries.length >= page.total) return entries
      // A page that gets no further would be asked for forever.
      if (page.entries.length === 0) throw new SessionError('bad-reply')
    }
  }

  async hash(path: string): Promise<Uint8Array> {
    return (await this.request('hash', { path })).sha256
  }

  /** Up to `length` bytes from `offset`; shorter at the end of the file. */
  async read(
    path: string,
    offset = 0,
    length = Infinity,
    { signal, onProgress }: TransferOptions = {},
  ): Promise<Uint8Array> {
    const size = this.device.maxChunk
    const end = offset + length
    const parts: Uint8Array[] = []
    const pending: { at: number; want: number; reply: Promise<Outcome<ReplyData<'read'>>> }[] = []
    let next = offset
    let done = 0
    for (;;) {
      checkAbort(signal)
      while (pending.length < this.options.window && next < end) {
        const want = Math.min(size, end - next)
        const reply = outcome(this.request('read', { path, offset: next, length: want }))
        pending.push({ at: next, want, reply })
        next += want
      }
      const head = pending.shift()
      if (!head) break
      const result = await head.reply
      if (!result.ok) throw result.error
      const { data } = result
      if (data.offset !== head.at || data.data.length > head.want) {
        throw new SessionError('bad-reply')
      }
      parts.push(data.data)
      done += data.data.length
      onProgress?.(done)
      // The end of the file. Requests sent past it are left to fail on their own.
      if (data.data.length < head.want) break
    }
    const out = new Uint8Array(done)
    let at = 0
    for (const part of parts) {
      out.set(part, at)
      at += part.length
    }
    return out
  }

  /**
   * Writes a file: the device checks it against `sha256` before it replaces anything. Needs an open
   * sync, and one write at a time.
   */
  async writeFile(
    path: string,
    data: Uint8Array,
    sha256: Uint8Array,
    options: TransferOptions = {},
  ): Promise<void> {
    checkAbort(options.signal)
    await this.request('writeBegin', { path, size: data.length, sha256 })
    try {
      await this.writeChunks(data, options)
      await this.request('writeEnd', {})
    } catch (error) {
      // Leaves the card as it was. After a cancel or disconnect the device has done so already.
      await outcome(this.request('writeAbort', {}))
      throw error
    }
  }

  async remove(path: string): Promise<void> {
    await this.request('delete', { path })
  }

  /** Replaces any file at `to`. */
  async rename(from: string, to: string): Promise<void> {
    await this.request('rename', { from, to })
  }

  async syncBegin(): Promise<void> {
    await this.request('syncBegin', {})
  }

  /** Ends a sync. After a cancel on the device this acknowledges it, so it resolves too. */
  async syncEnd(): Promise<void> {
    const result = await outcome(this.request('syncEnd', {}))
    this.syncing = false
    if (result.ok || result.error.code === 'cancelled') this.cancelled = false
    else throw result.error
  }

  paramGet(page: number, id: number): Promise<ParamValue> {
    return this.request('paramGet', { page, id })
  }

  /** The value the device applied, which may be clamped. */
  paramSet(page: number, id: number, value: number): Promise<ParamValue> {
    return this.request('paramSet', { page, id, value })
  }

  async paramDump(page: number): Promise<{ id: number; value: number }[]> {
    const entries: { id: number; value: number }[] = []
    let first = 0
    while (first !== DUMP_DONE) {
      const reply = await this.request('paramDump', { page, first })
      if (reply.page !== page || reply.next <= first) throw new SessionError('bad-reply')
      entries.push(...reply.entries)
      first = reply.next
    }
    return entries
  }

  async screenSubscribe(flags: ScreenFlags): Promise<void> {
    await this.request('screenSubscribe', flags)
  }

  /** Firmware that shares its screen but can't do this answers `unknown-command`. */
  async modeSet(mode: number): Promise<void> {
    await this.request('modeSet', { mode })
  }

  /**
   * Has the MD-7 play `text`, AMY wire text, as factory patch `patch` until another is sent, a sync
   * ends or it's switched off. It refuses text its own checks don't pass as `bad-format`.
   */
  async patchEdit(patch: number, text: string): Promise<void> {
    // A `PATCH_EDIT` around its text is 7 header, 6 numbers and `F7`.
    const size = this.device.maxMessage - 14
    for (let offset = 0; offset < text.length; offset += size) {
      const piece = text.slice(offset, offset + size)
      await this.request('patchEdit', { patch, total: text.length, offset, text: piece })
    }
  }

  /**
   * Chunks go `window` at a time. If one is refused as out of order, something was lost: the rest
   * of the window is waited for, then chunks go one at a time from the first unconfirmed offset.
   * A chunk sent again on its own and refused is one the device already has, since everything
   * before it is confirmed.
   */
  private async writeChunks(
    data: Uint8Array,
    { signal, onProgress }: TransferOptions,
  ): Promise<void> {
    const size = this.device.maxChunk
    const count = Math.ceil(data.length / size)
    let window = this.options.window
    let base = 0
    let next = 0
    let sent = 0
    const pending: { i: number; probe: boolean; reply: Promise<Outcome<unknown>> }[] = []
    /** Whether the device took chunk `i`; throws unless it only refused the order. */
    const settle = async ({ i, reply }: (typeof pending)[number]) => {
      const result = await reply
      if (result.ok) base = Math.max(base, i + 1)
      else if (result.error.code !== 'out-of-order') throw result.error
      return result.ok
    }
    while (base < count) {
      checkAbort(signal)
      while (pending.length < window && next < count) {
        const offset = next * size
        const reply = this.request('writeChunk', {
          offset,
          data: data.subarray(offset, offset + size),
        }).then((answer) => {
          if (answer.offset !== offset) throw new SessionError('bad-reply')
        })
        pending.push({ i: next, probe: window === 1 && next < sent, reply: outcome(reply) })
        next++
        sent = Math.max(sent, next)
      }
      const head = pending.shift()
      // Nothing left to send or wait for, yet chunks are unconfirmed.
      if (!head) throw new SessionError('out-of-order')
      if (!(await settle(head))) {
        if (head.probe && head.i === base) {
          base++
        } else {
          for (const chunk of pending.splice(0)) await settle(chunk)
          window = 1
          next = base
        }
      }
      next = Math.max(next, base)
      onProgress?.(Math.min(base * size, data.length))
    }
  }

  private request<C extends CommandName>(command: C, data: RequestData<C>): Promise<ReplyData<C>> {
    return new Promise((resolve, reject) => {
      const refusal = this.refusal(command, data)
      if (refusal) {
        reject(refusal)
        return
      }
      this.queue.push({ command, data, resolve, reject })
      this.pump()
    })
  }

  /** Why a request can't be sent, if it can't. */
  private refusal<C extends CommandName>(command: C, data: RequestData<C>): SessionError | null {
    if (this.down) return new SessionError(this.down)
    if (this.cancelled && isCard(command) && !AFTER_CANCEL.has(command)) {
      return new SessionError('cancelled')
    }
    if (this.info) {
      const wanted = needs(command, data)
      const { capabilities } = this.info
      if (wanted.length && !wanted.some((name) => capabilities[name])) {
        return new SessionError('not-supported')
      }
    }
    try {
      const { length } = encodeRequest(1, command, data)
      if (length > (this.info?.maxMessage ?? MAX_MESSAGE)) return new SessionError('too-long')
    } catch (error) {
      if (!(error instanceof EncodeFailure)) throw error
      return new SessionError(error.code, { cause: error })
    }
    return null
  }

  private pump(): void {
    while (!this.down && !this.resending) {
      const job = this.queue[0]
      if (!job) return
      const shares =
        PIPELINED.has(job.command) &&
        this.inflight.size < this.options.window &&
        [...this.inflight.values()].every((other) => PIPELINED.has(other.command))
      if (this.inflight.size > 0 && !shares) return
      this.queue.shift()
      do this.seq = (this.seq % 0x7f) + 1
      while (this.inflight.has(this.seq))
      const bytes = encodeRequest(this.seq, job.command, job.data as never)
      const pending: Pending = { ...job, seq: this.seq, bytes, attempts: 0, overdue: false }
      this.inflight.set(pending.seq, pending)
      this.transmit(pending)
    }
  }

  private transmit(pending: Pending): void {
    pending.attempts++
    pending.timer = setTimeout(() => this.expire(pending), this.options.timeoutMs)
    try {
      this.transport.send(pending.bytes)
    } catch {
      this.shutdown('disconnected')
      return
    }
    this.armKeepalive()
  }

  private expire(pending: Pending): void {
    if (this.resending && this.resending !== pending) {
      pending.overdue = true
      return
    }
    const retries = SLOW.has(pending.command) ? this.options.slowRetries : this.options.retries
    if (pending.attempts > retries) {
      this.finish(pending, () => pending.reject(new SessionError('timeout')))
      return
    }
    this.resending = pending
    this.transmit(pending)
  }

  /** Takes a request out of flight, then lets the next one go. */
  private finish(pending: Pending, settle: () => void): void {
    clearTimeout(pending.timer)
    this.inflight.delete(pending.seq)
    if (this.resending === pending) this.resending = null
    settle()
    const overdue = [...this.inflight.values()].find((other) => other.overdue)
    if (overdue && !this.resending) {
      overdue.overdue = false
      this.expire(overdue)
    }
    this.pump()
    this.armKeepalive()
  }

  /** A `PING` a second after the last traffic, while the device would miss us (spec §4). */
  private armKeepalive(): void {
    clearTimeout(this.keepalive)
    const open = () => !this.down && (this.syncing || this.screen)
    if (!open()) return
    this.keepalive = setTimeout(() => {
      // A `SYNC_STATE` notice may have ended it since.
      if (!open()) return
      if (this.inflight.size === 0 && this.queue.length === 0) {
        void outcome(this.request('ping', {}))
      } else {
        this.armKeepalive()
      }
    }, PING_MS)
  }

  private receive(bytes: Uint8Array): void {
    if (this.down) return
    const decoded = decodeMessage(bytes)
    if (!decoded.ok) {
      const pending = this.inflight.get(decoded.seq ?? 0)
      // A device speaking another version can't be understood, but it did answer.
      if (decoded.error === 'bad-version' && pending) {
        this.finish(pending, () => pending.reject(new SessionError('bad-version')))
      } else {
        this.ignoredCount++
      }
      return
    }
    const { message } = decoded
    if (message.kind === 'notice') this.notice(message)
    else this.reply(message)
  }

  private reply(message: Extract<Message, { kind: 'reply' }>): void {
    const pending = this.inflight.get(message.seq)
    // An unknown command number has no name, so it never matches.
    if (!pending || message.command !== pending.command) {
      this.ignoredCount++
      return
    }
    // Flags change before the next request goes, so it sees them.
    if (message.status === 'ok') {
      this.applied(pending)
      this.finish(pending, () => pending.resolve(message.data as never))
    } else {
      if (message.status === 'cancelled') this.cancel()
      // The device can end a sync without telling us, after 3 s of silence.
      else if (message.status === 'not-syncing') this.syncing = false
      this.finish(pending, () => pending.reject(new SessionError(message.status)))
    }
  }

  /** Keeps track of what the device now holds open. */
  private applied({ command, data }: Pending): void {
    if (command === 'syncBegin') {
      this.syncing = true
      this.cancelled = false
    } else if (command === 'syncEnd') {
      this.syncing = false
    } else if (command === 'screenSubscribe') {
      const { state, tiles } = data as RequestData<'screenSubscribe'>
      this.screen = state || tiles
    }
  }

  private notice(message: Extract<Message, { kind: 'notice' }>): void {
    if (message.notice === 'syncState') {
      if (message.data.state === 'cancelled') this.cancel()
      else if (message.data.state === 'ended') this.syncing = false
    }
    this.emit({ type: message.notice, ...message.data } as SessionEvent)
  }

  /** The user cancelled on the device: nothing more for the card until it is acknowledged. */
  private cancel(): void {
    this.cancelled = true
    this.syncing = false
    const stopped = this.queue.filter(
      (job) => isCard(job.command) && !AFTER_CANCEL.has(job.command),
    )
    for (const job of stopped) {
      this.queue.splice(this.queue.indexOf(job), 1)
      job.reject(new SessionError('cancelled'))
    }
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event)
  }

  private shutdown(reason: 'closed' | 'disconnected'): void {
    if (this.down) return
    this.down = reason
    this.unsubscribe()
    clearTimeout(this.keepalive)
    const jobs = [...this.inflight.values(), ...this.queue.splice(0)]
    for (const pending of this.inflight.values()) clearTimeout(pending.timer)
    this.inflight.clear()
    this.resending = null
    for (const job of jobs) job.reject(new SessionError(reason))
    if (reason === 'disconnected') this.emit({ type: 'disconnected' })
  }
}

export type { Md7Session }

/** Opens a session and says `HELLO`. Rejects with a `SessionError`. */
export function connectMd7(
  transport: SysexTransport,
  options: SessionOptions = {},
): Promise<Md7Session> {
  return Md7Session.open(transport, options)
}
