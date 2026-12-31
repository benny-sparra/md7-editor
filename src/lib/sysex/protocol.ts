/**
 * The MD-7 SysEx protocol: framing and every request, reply and notice (docs/plan/sysex-sync.md §4;
 * the full spec is `doc/sysex_implementation.md` in the sound engine repository).
 *
 *     F0 7D 4D 37 <proto> <seq> <cmd> <payload…> F7
 *
 * The editor uses `encodeRequest` and `decodeMessage`. The other direction (`decodeRequest`,
 * `encodeReply`, `encodeNotice`) is what a device does, for the fake MD-7 and round-trip tests.
 * Everything decoded is untrusted: decoding never throws, it returns a code.
 */
import {
  DecodeFailure,
  EncodeFailure,
  Reader,
  checkedBlob,
  blob,
  counted,
  oneOf,
  packed,
  s14,
  str,
  struct,
  u14,
  u35,
  u7,
  type Codec,
  type DecodeFailureCode,
  type Infer,
} from '@/lib/sysex/encoding'

export const PROTOCOL_VERSION = 1
/** Longest message, `F0` and `F7` included. */
export const MAX_MESSAGE = 512
/** Most raw bytes in one `READ` reply or `WRITE_CHUNK`. */
export const MAX_CHUNK = 384
/** `PARAM_DUMP`'s "next id" when there are no more. */
export const DUMP_DONE = 0x7f

const PREFIX = [0xf0, 0x7d, 0x4d, 0x37] as const
/** Header, then the closing `F7`. */
const MIN_MESSAGE = 8
const REPLY_OFFSET = 0x40

const empty = struct({})

const flag: Codec<boolean> = {
  read: (reader) => oneOf(['0', '1']).read(reader) === '1',
  write: (out, value) => u7.write(out, value ? 1 : 0),
}

/**
 * `SCREEN_SUBSCRIBE`'s bit field. With `objects` the MD-7 sends what it draws instead of pixels;
 * firmware without that refuses the request as `bad-format`.
 */
export interface ScreenFlags {
  state: boolean
  tiles: boolean
  objects?: boolean
}

const screenFlags: Codec<ScreenFlags> = {
  read(reader) {
    const bits = reader.byte()
    if (bits > 7) throw new DecodeFailure('bad-value')
    return {
      state: (bits & 1) !== 0,
      tiles: (bits & 2) !== 0,
      ...(bits & 4 && { objects: true }),
    }
  },
  write: (out, { state, tiles, objects }) =>
    u7.write(out, (state ? 1 : 0) | (tiles ? 2 : 0) | (objects ? 4 : 0)),
}

/** Three `u7`s; `7F 7F 7F` means the board's version isn't known. */
const version: Codec<readonly [number, number, number] | null> = {
  read(reader) {
    const parts = [reader.byte(), reader.byte(), reader.byte()] as const
    return parts.every((part) => part === 0x7f) ? null : parts
  },
  write(out, value) {
    for (const part of value ?? [0x7f, 0x7f, 0x7f]) u7.write(out, part)
  },
}

/** A `LIST` entry's name: one path segment, so it can't lead anywhere else. */
const entryName: Codec<string> = {
  read(reader) {
    const name = str.read(reader)
    if (name === '' || name === '.' || name === '..' || /[/\\]/.test(name)) {
      throw new DecodeFailure('bad-value')
    }
    return name
  },
  write: (out, value) => str.write(out, value),
}

/** UTF-8 text as a blob. */
const text: Codec<string> = {
  read: (reader) => new TextDecoder().decode(blob(MAX_MESSAGE).read(reader)),
  write: (out, value) => blob(MAX_MESSAGE).write(out, new TextEncoder().encode(value)),
}

/** Printable ASCII up to the end of the message, as it is. */
const restOfText: Codec<string> = {
  read(reader) {
    let value = ''
    while (!reader.done) {
      const byte = reader.byte()
      if (byte < 0x20 || byte > 0x7e) throw new DecodeFailure('bad-value')
      value += String.fromCharCode(byte)
    }
    return value
  },
  write(out, value) {
    if (!/^[\x20-\x7e]*$/.test(value)) throw new EncodeFailure('bad-argument')
    for (let i = 0; i < value.length; i++) out.push(value.charCodeAt(i))
  },
}

const chunk = checkedBlob(MAX_CHUNK)
const param = struct({ page: u7, id: u7, value: s14 })
const sha256 = packed(32)

export const COMMANDS = {
  hello: {
    code: 0x01,
    request: struct({ protocol: u7, maxMessage: u14 }),
    reply: struct({
      protocol: u7,
      boardC: version,
      boardA: version,
      boardB: version,
      capabilities: u14,
      maxMessage: u14,
      maxChunk: u14,
    }),
  },
  ping: { code: 0x02, request: empty, reply: empty },
  paramGet: { code: 0x10, request: struct({ page: u7, id: u7 }), reply: param },
  paramSet: { code: 0x11, request: param, reply: param },
  paramDump: {
    code: 0x12,
    request: struct({ page: u7, first: u7 }),
    reply: struct({ page: u7, entries: counted(struct({ id: u7, value: s14 })), next: u7 }),
  },
  screenSubscribe: { code: 0x18, request: screenFlags, reply: empty },
  /** Switches the MD-7 to a mode, numbered as in `SCREEN_STATE`. */
  modeSet: { code: 0x19, request: struct({ mode: u7 }), reply: struct({ mode: u7 }) },
  cardInfo: {
    code: 0x20,
    request: empty,
    reply: struct({ mounted: flag, totalKib: u35, freeKib: u35, serial: u35, label: str }),
  },
  list: {
    code: 0x21,
    request: struct({ dir: str, first: u14 }),
    reply: struct({
      total: u14,
      entries: counted(
        struct({
          kind: oneOf(['file', 'folder']),
          size: u35,
          /** FAT date (high 16 bits) and time, 0 when unknown. */
          modified: u35,
          name: entryName,
        }),
      ),
    }),
  },
  hash: { code: 0x22, request: struct({ path: str }), reply: struct({ sha256 }) },
  read: {
    code: 0x23,
    request: struct({ path: str, offset: u35, length: u14 }),
    reply: struct({ offset: u35, data: chunk }),
  },
  writeBegin: { code: 0x24, request: struct({ path: str, size: u35, sha256 }), reply: empty },
  writeChunk: {
    code: 0x25,
    request: struct({ offset: u35, data: chunk }),
    reply: struct({ offset: u35 }),
  },
  writeEnd: { code: 0x26, request: empty, reply: empty },
  writeAbort: { code: 0x27, request: empty, reply: empty },
  delete: { code: 0x28, request: struct({ path: str }), reply: empty },
  rename: { code: 0x29, request: struct({ from: str, to: str }), reply: empty },
  syncBegin: { code: 0x2a, request: empty, reply: empty },
  syncEnd: { code: 0x2b, request: empty, reply: empty },
  /**
   * Plays an edited patch from memory, without the card. `text` is a piece of the AMY wire text,
   * `total` characters long; the MD-7 takes it up once it has all of it.
   */
  patchEdit: {
    code: 0x2c,
    request: struct({ patch: u14, total: u14, offset: u14, text: restOfText }),
    reply: empty,
  },
} as const

/** Largest screen area: the whole 428 × 142 screen. */
const tileCodec = struct({
  frame: u14,
  x: u14,
  y: u14,
  width: u14,
  height: u14,
  /**
   * `runs` (2) is what the firmware sends for pixels, and `objects` (3) for what it draws;
   * `palette` (1) was a draft and is never sent.
   */
  format: oneOf(['rgb565', 'palette', 'runs', 'objects']),
  /**
   * Still in `format`, and not yet checked against `crc`: the screen mirror checks and decodes
   * it, since a tile that fails is its cue to ask for a whole frame (`src/lib/screen/`).
   */
  pixels: blob(MAX_MESSAGE),
  crc: u35,
})

const screenTile: typeof tileCodec = {
  read(reader) {
    const tile = tileCodec.read(reader)
    const { x, y, width, height } = tile
    if (width === 0 || height === 0 || x + width > 428 || y + height > 142) {
      throw new DecodeFailure('bad-value')
    }
    return tile
  },
  write: (out, value) => tileCodec.write(out, value),
}

const NOTICES = {
  paramChanged: { code: 0x70, payload: param },
  screenState: { code: 0x71, payload: struct({ mode: u7, page: u7, row: u7, text }) },
  screenTile: { code: 0x72, payload: screenTile },
  /** `path` is `""` when several files changed. */
  cardChanged: { code: 0x73, payload: struct({ path: str }) },
  syncState: { code: 0x74, payload: struct({ state: oneOf(['ended', 'active', 'cancelled']) }) },
} as const

/** Error codes (spec §8), by wire value from `01`. */
const ERROR_STATUSES = [
  'unknown-command',
  'bad-format',
  'bad-crc',
  'busy',
  'not-syncing',
  'invalid-path',
  'not-found',
  'no-space',
  'io-error',
  'hash-mismatch',
  'not-supported',
  'out-of-order',
  'cancelled',
  'bad-version',
  'no-card',
] as const

export type ErrorStatus = (typeof ERROR_STATUSES)[number]
export type CommandName = keyof typeof COMMANDS
export type NoticeName = keyof typeof NOTICES
export type RequestData<C extends CommandName> = Infer<(typeof COMMANDS)[C]['request']>
export type ReplyData<C extends CommandName> = Infer<(typeof COMMANDS)[C]['reply']>
export type NoticeData<N extends NoticeName> = Infer<(typeof NOTICES)[N]['payload']>

type Notice = {
  [N in NoticeName]: { kind: 'notice'; notice: N; data: NoticeData<N> }
}[NoticeName]

type OkReply = {
  [C in CommandName]: {
    kind: 'reply'
    seq: number
    command: C
    status: 'ok'
    data: ReplyData<C>
  }
}[CommandName]

interface ErrorReply {
  kind: 'reply'
  seq: number
  /** `null` when the reply is to a command number this editor doesn't know. */
  command: CommandName | null
  /** The request's command number. */
  code: number
  status: ErrorStatus
}

export type Message = OkReply | ErrorReply | Notice

type DecodeErrorCode =
  | DecodeFailureCode
  | 'not-sysex'
  | 'not-md7'
  | 'too-long'
  | 'trailing-bytes'
  | 'bad-byte'
  | 'bad-version'
  | 'unknown-command'

export interface DecodeError {
  ok: false
  error: DecodeErrorCode
  /** Set once the header has been read, so a reply can still be matched to its request. */
  seq?: number
  cmd?: number
}

export type DecodeResult = { ok: true; message: Message } | DecodeError

const names = Object.keys(COMMANDS) as CommandName[]
const commandByCode = new Map(names.map((name) => [COMMANDS[name].code as number, name]))
const noticeByCode = new Map(
  (Object.keys(NOTICES) as NoticeName[]).map((name) => [NOTICES[name].code as number, name]),
)

function frame(seq: number, cmd: number, write: (out: number[]) => void): Uint8Array {
  const out: number[] = [...PREFIX, PROTOCOL_VERSION]
  u7.write(out, seq)
  u7.write(out, cmd)
  write(out)
  out.push(0xf7)
  if (out.length > MAX_MESSAGE) throw new EncodeFailure('too-long')
  return Uint8Array.from(out)
}

/** A request's bytes. Throws `EncodeFailure` for a value the wire can't carry. */
export function encodeRequest<C extends CommandName>(
  seq: number,
  command: C,
  data: RequestData<C>,
): Uint8Array {
  if (seq === 0) throw new EncodeFailure('bad-argument')
  const { code, request } = COMMANDS[command]
  return frame(seq, code, (out) => (request as Codec<RequestData<C>>).write(out, data))
}

export function encodeReply<C extends CommandName>(
  seq: number,
  command: C,
  data: ReplyData<C>,
): Uint8Array {
  const { code, reply } = COMMANDS[command]
  return frame(seq, code + REPLY_OFFSET, (out) => {
    out.push(0)
    ;(reply as Codec<ReplyData<C>>).write(out, data)
  })
}

export function encodeErrorReply(seq: number, code: number, status: ErrorStatus): Uint8Array {
  return frame(seq, code + REPLY_OFFSET, (out) => out.push(ERROR_STATUSES.indexOf(status) + 1))
}

export function encodeNotice<N extends NoticeName>(notice: N, data: NoticeData<N>): Uint8Array {
  const { code, payload } = NOTICES[notice]
  return frame(0, code, (out) => (payload as Codec<NoticeData<N>>).write(out, data))
}

/** The header of a message that is ours and well formed enough to parse. */
function open(bytes: Uint8Array): DecodeError | { ok: true; seq: number; cmd: number } {
  if (bytes[0] !== 0xf0) return { ok: false, error: 'not-sysex' }
  if (bytes.length > MAX_MESSAGE) return { ok: false, error: 'too-long' }
  if (bytes.length < MIN_MESSAGE) return { ok: false, error: 'truncated' }
  if (bytes[bytes.length - 1] !== 0xf7) return { ok: false, error: 'not-sysex' }
  if (PREFIX.some((byte, i) => bytes[i] !== byte)) return { ok: false, error: 'not-md7' }
  if (bytes.subarray(1, -1).some((byte) => byte > 0x7f)) return { ok: false, error: 'bad-byte' }
  const [proto, seq, cmd] = bytes.subarray(4, 7)
  if (proto !== PROTOCOL_VERSION) return { ok: false, error: 'bad-version', seq, cmd }
  return { ok: true, seq, cmd }
}

/** Runs a payload parser over the whole payload, turning its failures into codes. */
function parse<T>(
  bytes: Uint8Array,
  read: (reader: Reader) => T,
): { ok: true; value: T } | DecodeError {
  const reader = new Reader(bytes.subarray(7, -1))
  const header = { seq: bytes[5], cmd: bytes[6] }
  try {
    const value = read(reader)
    return reader.done ? { ok: true, value } : { ok: false, error: 'trailing-bytes', ...header }
  } catch (error) {
    if (!(error instanceof DecodeFailure)) throw error
    return { ok: false, error: error.code, ...header }
  }
}

/** A reply or notice from the device. */
export function decodeMessage(bytes: Uint8Array): DecodeResult {
  const header = open(bytes)
  if (!header.ok) return header
  const { seq, cmd } = header

  const notice = noticeByCode.get(cmd)
  if (notice !== undefined) {
    if (seq !== 0) return { ok: false, error: 'bad-value', seq, cmd }
    const result = parse(bytes, (reader) => NOTICES[notice].payload.read(reader))
    if (!result.ok) return result
    return { ok: true, message: { kind: 'notice', notice, data: result.value } as Notice }
  }

  if (cmd < REPLY_OFFSET || cmd >= 0x70) return { ok: false, error: 'unknown-command', seq, cmd }
  if (seq === 0) return { ok: false, error: 'bad-value', seq, cmd }
  const code = cmd - REPLY_OFFSET
  const command = commandByCode.get(code) ?? null
  const result = parse(bytes, (reader): Message | null => {
    const status = reader.byte()
    if (status !== 0) {
      const name = ERROR_STATUSES[status - 1]
      if (name === undefined) throw new DecodeFailure('bad-value')
      return { kind: 'reply', seq, command, code, status: name }
    }
    if (command === null) return null
    const data = COMMANDS[command].reply.read(reader)
    return { kind: 'reply', seq, command, status: 'ok', data } as OkReply
  })
  if (!result.ok) return result
  if (result.value === null) return { ok: false, error: 'unknown-command', seq, cmd }
  return { ok: true, message: result.value }
}

export type DecodedRequest = {
  [C in CommandName]: { ok: true; seq: number; command: C; data: RequestData<C> }
}[CommandName]

/** A request, as the device reads it. */
export function decodeRequest(bytes: Uint8Array): DecodedRequest | DecodeError {
  const header = open(bytes)
  if (!header.ok) return header
  const { seq, cmd } = header
  const command = commandByCode.get(cmd)
  if (command === undefined) return { ok: false, error: 'unknown-command', seq, cmd }
  if (seq === 0) return { ok: false, error: 'bad-value', seq, cmd }
  const result = parse(bytes, (reader) => COMMANDS[command].request.read(reader))
  if (!result.ok) return result
  return { ok: true, seq, command, data: result.value } as DecodedRequest
}
