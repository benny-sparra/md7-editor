import { describe, expect, it } from 'vitest'
import {
  EncodeFailure,
  Reader,
  blob,
  checkedBlob,
  crc32,
  pack,
  s14,
  str,
  u35,
} from '@/lib/sysex/encoding'
import {
  MAX_CHUNK,
  MAX_MESSAGE,
  decodeMessage,
  decodeRequest,
  encodeErrorReply,
  encodeNotice,
  encodeReply,
  encodeRequest,
  type CommandName,
  type NoticeData,
  type NoticeName,
  type ReplyData,
  type RequestData,
} from '@/lib/sysex/protocol'

const hex = (text: string) => Uint8Array.from(text.split(' '), (byte) => parseInt(byte, 16))
const bytes = (...values: number[]) => Uint8Array.from(values)
const ascii = (text: string) => new TextEncoder().encode(text)
const written = <T>(
  codec: { write(out: number[], value: T): void },
  value: T,
): Uint8Array<ArrayBuffer> => {
  const out: number[] = []
  codec.write(out, value)
  return Uint8Array.from(out)
}

const WAV = hex('52 49 46 46 24 00 00 00 57 41 56 45')
/** SHA-256 of `WAV`, as the golden `WRITE_BEGIN` carries it. */
const WAV_SHA = new Uint8Array(await crypto.subtle.digest('SHA-256', WAV.slice()))

describe('spec §9 golden vectors', () => {
  it('packs 8-to-7', () => {
    const raw = hex('00 7F 80 FF 01 02 03 84')
    expect(Uint8Array.from(pack(raw))).toEqual(hex('0C 00 7F 00 7F 01 02 03 01 04'))
  })

  it('takes the CRC of 123456789', () => {
    expect(crc32(ascii('123456789'))).toBe(0xcbf43926)
    expect(written(u35, 0xcbf43926)).toEqual(hex('26 72 50 5F 0C'))
  })

  it('encodes s14 and u35', () => {
    expect(written(s14, -1)).toEqual(hex('7F 3F'))
    expect(written(u35, 1_000_000)).toEqual(hex('40 04 3D 00 00'))
  })

  const requests: [string, Uint8Array, string][] = [
    [
      'HELLO',
      encodeRequest(1, 'hello', { protocol: 1, maxMessage: 512 }),
      'F0 7D 4D 37 01 01 01 01 00 04 F7',
    ],
    ['PING', encodeRequest(2, 'ping', {}), 'F0 7D 4D 37 01 02 02 F7'],
    [
      'PARAM_SET',
      encodeRequest(4, 'paramSet', { page: 0, id: 1, value: 100 }),
      'F0 7D 4D 37 01 04 11 00 01 64 40 F7',
    ],
    [
      'LIST',
      encodeRequest(5, 'list', { dir: 'SETS', first: 0 }),
      'F0 7D 4D 37 01 05 21 53 45 54 53 00 00 00 F7',
    ],
    [
      'WRITE_BEGIN',
      encodeRequest(6, 'writeBegin', { path: 'KICK.WAV', size: 12, sha256: WAV_SHA }),
      'F0 7D 4D 37 01 06 24 4B 49 43 4B 2E 57 41 56 00 0C 00 00 00 00 50 61 60 7E 27 1F 58 6C 2D 76 4A 44 0B 25 39 4C 12 2C 6C 1C 45 69 34 4B 51 5D 03 12 7F 5D 0C 60 08 48 5F 2C 15 F7',
    ],
    [
      'WRITE_CHUNK',
      encodeRequest(7, 'writeChunk', { offset: 0, data: WAV }),
      'F0 7D 4D 37 01 07 25 00 00 00 00 00 0C 00 00 52 49 46 46 24 00 00 00 00 57 41 56 45 71 36 57 42 08 F7',
    ],
  ]

  it.each(requests)('encodes the %s request', (_, encoded, golden) => {
    expect(encoded).toEqual(hex(golden))
    expect(decodeRequest(encoded)).toMatchObject({ ok: true })
  })

  const helloData = {
    protocol: 1,
    boardC: [1, 2, 0],
    boardA: [1, 1, 0],
    boardB: null,
    capabilities: 7,
    maxMessage: 512,
    maxChunk: 384,
  } as const

  const tile = new Uint8Array([2, 0, 0, 0xff, 0xff, 0xf0, 0xf1])

  const replies: [string, string, Uint8Array, unknown][] = [
    [
      'HELLO reply',
      'F0 7D 4D 37 01 01 41 00 01 01 02 00 01 01 00 7F 7F 7F 07 00 00 04 00 03 F7',
      encodeReply(1, 'hello', helloData),
      { kind: 'reply', seq: 1, command: 'hello', status: 'ok', data: helloData },
    ],
    [
      'unknown-command reply',
      'F0 7D 4D 37 01 03 6F 01 F7',
      encodeErrorReply(3, 0x2f, 'unknown-command'),
      { kind: 'reply', seq: 3, command: null, code: 0x2f, status: 'unknown-command' },
    ],
    [
      'PARAM_SET reply',
      'F0 7D 4D 37 01 04 51 00 00 01 64 40 F7',
      encodeReply(4, 'paramSet', { page: 0, id: 1, value: 100 }),
      { command: 'paramSet', status: 'ok', data: { page: 0, id: 1, value: 100 } },
    ],
    [
      'PARAM_CHANGED',
      'F0 7D 4D 37 01 00 70 00 0D 7F 3F F7',
      encodeNotice('paramChanged', { page: 0, id: 13, value: -1 }),
      { kind: 'notice', notice: 'paramChanged', data: { page: 0, id: 13, value: -1 } },
    ],
    [
      'LIST reply',
      'F0 7D 4D 37 01 05 61 00 01 00 01 00 2C 02 00 00 00 00 00 00 00 00 41 2E 4A 53 4F 4E 00 F7',
      encodeReply(5, 'list', {
        total: 1,
        entries: [{ kind: 'file', size: 300, modified: 0, name: 'A.JSON' }],
      }),
      { data: { total: 1, entries: [{ kind: 'file', size: 300, name: 'A.JSON' }] } },
    ],
    [
      'WRITE_CHUNK reply',
      'F0 7D 4D 37 01 07 65 00 00 00 00 00 00 F7',
      encodeReply(7, 'writeChunk', { offset: 0 }),
      { command: 'writeChunk', data: { offset: 0 } },
    ],
  ]

  it.each(replies)('encodes and decodes the %s', (_, golden, encoded, message) => {
    expect(encoded).toEqual(hex(golden))
    expect(decodeMessage(hex(golden))).toMatchObject({ ok: true, message })
  })

  it('encodes and decodes the SCREEN_TILE notice', () => {
    const golden = hex(
      'F0 7D 4D 37 01 00 72 01 00 00 00 00 00 20 00 01 00 01 07 00 78 02 00 00 7F 7F 70 71 7C 3E 23 23 0B F7',
    )
    const decoded = decodeMessage(golden)
    expect(decoded).toMatchObject({
      ok: true,
      message: {
        notice: 'screenTile',
        data: { frame: 1, x: 0, y: 0, width: 32, height: 1, format: 'palette' },
      },
    })
    if (!decoded.ok || decoded.message.kind !== 'notice') throw new Error('not a notice')
    if (decoded.message.notice !== 'screenTile') throw new Error('not a tile')
    // A two-colour palette: black, white, then a run of 16 of each.
    expect(decoded.message.data.pixels).toEqual(tile)
    expect(decoded.message.data.crc).toBe(crc32(tile))
    expect(encodeNotice('screenTile', decoded.message.data)).toEqual(golden)
  })

  it('decodes the format 2 SCREEN_TILE vector, leaving the CRC to the mirror', () => {
    const golden = hex(
      'F0 7D 4D 37 01 00 72 2C 02 08 00 10 00 04 00 02 00 02 0A 00 58 02 00 00 7F 7F 21 71 04 01 00 51 34 4D 02 1F 0A F7',
    )
    const decoded = decodeMessage(golden)
    if (!decoded.ok || decoded.message.kind !== 'notice') throw new Error('not a notice')
    if (decoded.message.notice !== 'screenTile') throw new Error('not a tile')
    const { data } = decoded.message
    expect(data).toMatchObject({ frame: 300, x: 8, y: 16, width: 4, height: 2, format: 'runs' })
    expect(data.pixels).toEqual(bytes(2, 0, 0, 0xff, 0xff, 0x21, 0xf1, 0x01, 0x00, 0xd1))
    expect(data.crc).toBe(crc32(data.pixels))
    expect(encodeNotice('screenTile', data)).toEqual(golden)
    // A tile with a bad CRC still arrives, so the mirror knows to ask for a whole frame.
    const bad = golden.slice()
    bad[bad.length - 2] ^= 1
    expect(decodeMessage(bad).ok).toBe(true)
  })
})

const sha = new Uint8Array(32).fill(0xa5)
const data = Uint8Array.from({ length: MAX_CHUNK }, (_, i) => (i * 37) % 256)

const REQUESTS: { [C in CommandName]: RequestData<C> } = {
  hello: { protocol: 1, maxMessage: 512 },
  ping: {},
  paramGet: { page: 2, id: 3 },
  paramSet: { page: 2, id: 3, value: -8192 },
  paramDump: { page: 3, first: 0 },
  screenSubscribe: { state: true, tiles: true },
  modeSet: { mode: 4 },
  cardInfo: {},
  list: { dir: '', first: 16383 },
  hash: { path: 'SETS/a.json' },
  read: { path: 'A.WAV', offset: 2 ** 35 - 1, length: 384 },
  writeBegin: { path: 'x'.repeat(63), size: 2 ** 32, sha256: sha },
  writeChunk: { offset: 384, data },
  writeEnd: {},
  writeAbort: {},
  delete: { path: 'A.WAV' },
  rename: { from: 'a'.repeat(63), to: 'b'.repeat(63) },
  syncBegin: {},
  syncEnd: {},
  patchEdit: { patch: 255, total: 1024, offset: 526, text: 'v0'.padEnd(498, '1') },
}

const param = { page: 1, id: 2, value: 8191 }
const REPLIES: { [C in CommandName]: ReplyData<C> } = {
  hello: {
    protocol: 1,
    boardC: [0, 0, 0],
    boardA: null,
    boardB: [127, 0, 127],
    capabilities: 31,
    maxMessage: 512,
    maxChunk: 384,
  },
  ping: {},
  paramGet: param,
  paramSet: param,
  paramDump: { page: 1, entries: [{ id: 0, value: 0 }], next: 127 },
  screenSubscribe: {},
  modeSet: { mode: 4 },
  cardInfo: { mounted: true, totalKib: 31_000_000, freeKib: 0, serial: 0xffffffff, label: 'MD7' },
  list: { total: 2, entries: [{ kind: 'folder', size: 0, modified: 123456, name: 'SETS' }] },
  hash: { sha256: sha },
  read: { offset: 768, data },
  writeBegin: {},
  writeChunk: { offset: 2 ** 34 },
  writeEnd: {},
  writeAbort: {},
  delete: {},
  rename: {},
  syncBegin: {},
  syncEnd: {},
  patchEdit: {},
}

const NOTICE_DATA: { [N in NoticeName]: NoticeData<N> } = {
  paramChanged: param,
  screenState: { mode: 1, page: 2, row: 3, text: 'Free Play\nPatch 12 – Ünïcode' },
  screenTile: {
    frame: 9,
    x: 400,
    y: 100,
    width: 28,
    height: 42,
    format: 'rgb565',
    pixels: data.slice(0, 200),
    crc: crc32(data.slice(0, 200)),
  },
  cardChanged: { path: '' },
  syncState: { state: 'cancelled' },
}

const commands = Object.keys(REQUESTS) as CommandName[]
const notices = Object.keys(NOTICE_DATA) as NoticeName[]

const everyReply = commands.map(
  (command) => [command, encodeReply(9, command, REPLIES[command])] as const,
)
const everyNotice = notices.map(
  (notice) => [notice, encodeNotice(notice, NOTICE_DATA[notice])] as const,
)
const everyRequest = commands.map(
  (command) => [command, encodeRequest(9, command, REQUESTS[command])] as const,
)

describe('round trips', () => {
  it.each(commands)('%s request', (command) => {
    const encoded = encodeRequest(127, command, REQUESTS[command])
    expect(encoded.length).toBeLessThanOrEqual(MAX_MESSAGE)
    expect(decodeRequest(encoded)).toEqual({ ok: true, seq: 127, command, data: REQUESTS[command] })
  })

  it.each(commands)('%s reply', (command) => {
    expect(decodeMessage(encodeReply(1, command, REPLIES[command]))).toEqual({
      ok: true,
      message: { kind: 'reply', seq: 1, command, status: 'ok', data: REPLIES[command] },
    })
  })

  it.each(notices)('%s notice', (notice) => {
    expect(decodeMessage(encodeNotice(notice, NOTICE_DATA[notice]))).toEqual({
      ok: true,
      message: { kind: 'notice', notice, data: NOTICE_DATA[notice] },
    })
  })

  it('every error status', () => {
    const statuses = [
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
    statuses.forEach((status, i) => {
      const encoded = encodeErrorReply(2, 0x22, status)
      expect(encoded[7]).toBe(i + 1)
      expect(decodeMessage(encoded)).toMatchObject({ message: { command: 'hash', status } })
    })
  })
})

describe('encoding limits', () => {
  it.each([
    ['seq 0', () => encodeRequest(0, 'ping', {})],
    ['seq 128', () => encodeRequest(128, 'ping', {})],
    ['a long string', () => encodeRequest(1, 'hash', { path: 'a'.repeat(64) })],
    ['a non-ASCII string', () => encodeRequest(1, 'hash', { path: 'café.wav' })],
    ['a NUL in a string', () => encodeRequest(1, 'hash', { path: 'a\0b' })],
    ['a chunk over 384', () => written(blob(MAX_CHUNK), new Uint8Array(385))],
    ['a short hash', () => written(checkedBlob(1), new Uint8Array(2))],
    [
      'a 31-byte SHA',
      () => encodeRequest(1, 'writeBegin', { path: 'a', size: 0, sha256: new Uint8Array(31) }),
    ],
    ['a negative offset', () => encodeRequest(1, 'writeChunk', { offset: -1, data })],
    ['a fraction', () => encodeRequest(1, 'paramGet', { page: 1.5, id: 0 })],
    ['an s14 out of range', () => written(s14, 8192)],
    ['a u35 out of range', () => written(u35, 2 ** 35)],
  ])('refuses %s', (_, encode) => {
    expect(encode).toThrow(EncodeFailure)
  })

  it('refuses a message over 512 bytes', () => {
    expect(() => encodeNotice('screenState', { mode: 0, page: 0, row: 0, text: 'a'.repeat(500) }))
      // 500 raw bytes is within the blob's own limit but not the message's once packed.
      .toThrow('too-long')
  })
})

describe('hostile input', () => {
  const errorOf = (message: Uint8Array) => {
    const result = decodeMessage(message)
    return result.ok ? 'ok' : result.error
  }
  const ping = encodeReply(2, 'ping', {})
  const patched = (message: Uint8Array, at: number, value: number) => {
    const copy = message.slice()
    copy[at] = value
    return copy
  }

  it('says what is wrong with a frame', () => {
    expect(errorOf(bytes())).toBe('not-sysex')
    expect(errorOf(bytes(0x90, 60, 100))).toBe('not-sysex')
    expect(errorOf(hex('F0 7E 7F 06 02 7D 4D 37 F7'))).toBe('not-md7')
    expect(errorOf(patched(ping, 1, 0x7e))).toBe('not-md7')
    expect(errorOf(patched(ping, 3, 0x38))).toBe('not-md7')
    expect(errorOf(patched(ping, ping.length - 1, 0))).toBe('not-sysex')
    expect(errorOf(patched(ping, 4, 2))).toBe('bad-version')
    expect(errorOf(new Uint8Array(513).fill(0xf0))).toBe('too-long')
    expect(decodeMessage(patched(ping, 4, 2))).toMatchObject({ seq: 2, cmd: 0x42 })
  })

  it('refuses any byte with bit 7 set', () => {
    for (let at = 1; at < ping.length - 1; at++) {
      expect(errorOf(patched(ping, at, ping[at] | 0x80))).toBe(at < 4 ? 'not-md7' : 'bad-byte')
    }
  })

  it('refuses unknown commands, statuses and seqs', () => {
    expect(errorOf(patched(ping, 6, 0x02))).toBe('unknown-command')
    expect(errorOf(patched(ping, 6, 0x7f))).toBe('unknown-command')
    expect(errorOf(patched(ping, 6, 0x6f))).toBe('unknown-command')
    expect(errorOf(patched(ping, 7, 0x10))).toBe('bad-value')
    expect(errorOf(patched(ping, 5, 0))).toBe('bad-value')
    expect(errorOf(patched(encodeNotice('cardChanged', { path: '' }), 5, 1))).toBe('bad-value')
    expect(decodeRequest(patched(ping, 6, 0x2f))).toMatchObject({ error: 'unknown-command' })
  })

  it('refuses an error reply with a payload after the status', () => {
    const reply = encodeErrorReply(1, 0x02, 'busy')
    expect(errorOf(bytes(...reply.slice(0, -1), 0, 0xf7))).toBe('trailing-bytes')
  })

  const truncations = (message: Uint8Array) =>
    Array.from({ length: message.length - 1 }, (_, length) => [
      // Cut off, then cut off but closed again.
      message.slice(0, length),
      bytes(...message.slice(0, length), 0xf7),
    ]).flat()

  it.each([...everyReply, ...everyNotice])('refuses %s cut at every position', (_, message) => {
    for (const cut of truncations(message)) {
      if (cut.length === message.length) continue
      expect(errorOf(cut)).not.toBe('ok')
    }
  })

  it.each(everyRequest)('refuses the %s request cut at every position', (_, message) => {
    for (const cut of truncations(message)) {
      if (cut.length === message.length) continue
      const result = decodeRequest(cut)
      // An edited patch's text runs to the end of the message, so a cut there reads as a shorter
      // piece, which the MD-7 finds out from the offsets.
      const shorter =
        result.ok &&
        result.command === 'patchEdit' &&
        REQUESTS.patchEdit.text.startsWith(result.data.text)
      expect(result.ok).toBe(shorter)
    }
  })

  it('refuses a patch text that isn’t printable ASCII', () => {
    const request = encodeRequest(9, 'patchEdit', REQUESTS.patchEdit)
    expect(decodeRequest(patched(request, 20, 0x1f))).toMatchObject({ error: 'bad-value' })
  })

  it.each([...everyReply, ...everyNotice])('refuses %s with a byte added', (_, message) => {
    expect(errorOf(bytes(...message.slice(0, -1), 0, 0xf7))).not.toBe('ok')
  })

  it('refuses a blob claiming more than is there', () => {
    // offset, then a length of 384 with 1 byte of data.
    const reply = hex('F0 7D 4D 37 01 01 63 00 00 00 00 00 00 00 03 00 41 F7')
    expect(errorOf(reply)).toBe('truncated')
  })

  it('refuses a blob over its limit before reading it', () => {
    const reply = hex('F0 7D 4D 37 01 01 63 00 00 00 00 00 00 7F 7F F7')
    expect(errorOf(reply)).toBe('bad-value')
  })

  it('refuses a bad CRC', () => {
    const reply = encodeReply(1, 'read', { offset: 0, data: WAV })
    expect(errorOf(patched(reply, reply.length - 2, reply[reply.length - 2] ^ 1))).toBe('bad-crc')
    expect(errorOf(patched(reply, 17, reply[17] ^ 1))).toBe('bad-crc')
  })

  it('refuses top bits for bytes a packed group lacks', () => {
    expect(() => blob(8).read(new Reader(bytes(1, 0, 0x02, 0x41)))).toThrow('bad-value')
  })

  it('refuses a string that is too long, unprintable or unterminated', () => {
    const read =
      (...values: number[]) =>
      () =>
        str.read(new Reader(bytes(...values)))
    expect(read(...Array<number>(64).fill(0x41), 0)).toThrow('bad-value')
    expect(read(0x0a, 0)).toThrow('bad-value')
    expect(read(0x41)).toThrow('truncated')
  })

  it.each(['', '.', '..', 'a/b', 'a\\b'])('refuses the listed name %j', (name) => {
    const reply = encodeReply(1, 'list', {
      total: 1,
      entries: [{ kind: 'file', size: 0, modified: 0, name }],
    })
    expect(errorOf(reply)).toBe('bad-value')
  })

  it.each([
    { x: 0, y: 0, width: 0, height: 1 },
    { x: 1, y: 0, width: 428, height: 1 },
    { x: 0, y: 142, width: 1, height: 1 },
  ])('refuses a tile outside the screen (%o)', (area) => {
    const notice = encodeNotice('screenTile', { ...NOTICE_DATA.screenTile, ...area })
    expect(errorOf(notice)).toBe('bad-value')
  })

  it('never throws on random bytes', () => {
    // A fixed seed, so a failure can be reproduced.
    let seed = 0x5eed
    const random = (limit: number) => (seed = (seed * 48271) % 0x7fffffff) % limit
    const header = [0xf0, 0x7d, 0x4d, 0x37, 0x01]
    for (let run = 0; run < 4000; run++) {
      const body = Array.from({ length: random(80) }, () => random(run % 5 === 0 ? 256 : 128))
      // Mostly plausible: our header, a real command number, then noise.
      const cmds = [0x41, 0x61, 0x63, 0x52, 0x70, 0x71, 0x72, 0x73, 0x74, random(128)]
      const message =
        run % 3 === 0
          ? bytes(...body)
          : bytes(...header, random(2), cmds[random(cmds.length)], ...body, 0xf7)
      expect(() => decodeMessage(message)).not.toThrow()
      expect(() => decodeRequest(message)).not.toThrow()
    }
  })

  it('never throws on real messages with bytes changed', () => {
    let seed = 7
    const random = (limit: number) => (seed = (seed * 48271) % 0x7fffffff) % limit
    for (const [, message] of [...everyReply, ...everyNotice]) {
      for (let run = 0; run < 100; run++) {
        const copy = patched(message, 6 + random(message.length - 7), random(128))
        expect(() => decodeMessage(copy)).not.toThrow()
      }
    }
  })
})
