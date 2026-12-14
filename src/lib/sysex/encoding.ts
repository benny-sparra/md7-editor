/**
 * The value encodings of the MD-7 SysEx protocol (spec §3). Every byte between `F0` and `F7` is
 * 7-bit. Each `Codec` reads and writes one value, so a message is declared once and both ends of it
 * come from the same definition. Reading throws `DecodeFailure` and writing throws `EncodeFailure`;
 * `protocol.ts` turns them into result codes.
 */

export const MAX_STR = 63

export type DecodeFailureCode = 'truncated' | 'bad-value' | 'bad-crc'

export class DecodeFailure extends Error {
  readonly code: DecodeFailureCode

  constructor(code: DecodeFailureCode) {
    super(code)
    this.name = 'DecodeFailure'
    this.code = code
  }
}

export type EncodeFailureCode = 'bad-argument' | 'too-long'

export class EncodeFailure extends Error {
  readonly code: EncodeFailureCode

  constructor(code: EncodeFailureCode) {
    super(code)
    this.name = 'EncodeFailure'
    this.code = code
  }
}

/** Reads the payload of one message, checking every length before it reads. */
export class Reader {
  private at = 0
  private readonly bytes: Uint8Array

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
  }

  get done(): boolean {
    return this.at === this.bytes.length
  }

  byte(): number {
    if (this.done) throw new DecodeFailure('truncated')
    return this.bytes[this.at++]
  }

  take(length: number): Uint8Array {
    if (length > this.bytes.length - this.at) throw new DecodeFailure('truncated')
    this.at += length
    return this.bytes.subarray(this.at - length, this.at)
  }
}

export interface Codec<T> {
  read(reader: Reader): T
  write(out: number[], value: T): void
}

export type Infer<C> = C extends Codec<infer T> ? T : never

/** An unsigned integer of `length` 7-bit bytes, low bits first. */
function uint(length: number): Codec<number> {
  const max = 2 ** (7 * length) - 1
  return {
    read(reader) {
      let value = 0
      // Multiplication, not shifts: u35 is wider than the 32 bits of `<<`.
      reader.take(length).forEach((byte, i) => (value += byte * 128 ** i))
      return value
    },
    write(out, value) {
      if (!Number.isInteger(value) || value < 0 || value > max) {
        throw new EncodeFailure('bad-argument')
      }
      for (let i = 0; i < length; i++) out.push(Math.floor(value / 128 ** i) % 128)
    },
  }
}

export const u7 = uint(1)
export const u14 = uint(2)
export const u35 = uint(5)

/** −8192 to 8191, sent as `u14` of the value plus 8192. */
export const s14: Codec<number> = {
  read: (reader) => u14.read(reader) - 8192,
  write: (out, value) => u14.write(out, value + 8192),
}

const printable = (code: number) => code >= 0x20 && code <= 0x7e

/** Printable ASCII, at most 63 characters, then `00`. */
export const str: Codec<string> = {
  read(reader) {
    let text = ''
    for (;;) {
      const byte = reader.byte()
      if (byte === 0) return text
      if (!printable(byte) || text.length === MAX_STR) throw new DecodeFailure('bad-value')
      text += String.fromCharCode(byte)
    }
  },
  write(out, value) {
    const codes = Array.from(value, (char) => char.charCodeAt(0))
    if (codes.length > MAX_STR || !codes.every(printable)) throw new EncodeFailure('bad-argument')
    out.push(...codes, 0)
  },
}

const packedLength = (length: number) => length + Math.ceil(length / 7)

/** 8-to-7: each group of up to 7 bytes follows a byte holding their top bits. */
export function pack(data: Uint8Array): number[] {
  const out: number[] = []
  for (let start = 0; start < data.length; start += 7) {
    const group = data.subarray(start, start + 7)
    out.push(group.reduce((high, byte, i) => high | ((byte >> 7) << i), 0))
    for (const byte of group) out.push(byte & 0x7f)
  }
  return out
}

/** `length` raw bytes from their packed form. */
function unpack(reader: Reader, length: number): Uint8Array {
  const packed = reader.take(packedLength(length))
  const data = new Uint8Array(length)
  for (let start = 0, at = 0; start < length; start += 7, at += 8) {
    const size = Math.min(7, length - start)
    const high = packed[at]
    // Top bits for bytes the group doesn't have: not something `pack` writes.
    if (high >> size) throw new DecodeFailure('bad-value')
    for (let i = 0; i < size; i++) data[start + i] = packed[at + 1 + i] | (((high >> i) & 1) << 7)
  }
  return data
}

/** Exactly `length` raw bytes, packed. */
export function packed(length: number): Codec<Uint8Array> {
  return {
    read: (reader) => unpack(reader, length),
    write(out, value) {
      if (value.length !== length) throw new EncodeFailure('bad-argument')
      out.push(...pack(value))
    },
  }
}

/** A `u14` raw length, then that many bytes packed. At most `max` raw bytes. */
export function blob(max: number): Codec<Uint8Array> {
  return {
    read(reader) {
      const length = u14.read(reader)
      if (length > max) throw new DecodeFailure('bad-value')
      return unpack(reader, length)
    },
    write(out, value) {
      if (value.length > max) throw new EncodeFailure('bad-argument')
      u14.write(out, value.length)
      out.push(...pack(value))
    },
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

/** The zlib / Ethernet CRC-32. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A `blob` followed by the CRC-32 of its raw bytes; reading checks it. */
export function checkedBlob(max: number): Codec<Uint8Array> {
  const data = blob(max)
  return {
    read(reader) {
      const value = data.read(reader)
      if (u35.read(reader) !== crc32(value)) throw new DecodeFailure('bad-crc')
      return value
    },
    write(out, value) {
      data.write(out, value)
      u35.write(out, crc32(value))
    },
  }
}

/** A `u7` that is one of `names`, by position. */
export function oneOf<const T extends string>(names: readonly T[]): Codec<T> {
  return {
    read(reader) {
      const name = names[reader.byte()]
      if (name === undefined) throw new DecodeFailure('bad-value')
      return name
    },
    write(out, value) {
      u7.write(out, names.indexOf(value))
    },
  }
}

/** A `u7` count, then that many items. */
export function counted<T>(item: Codec<T>): Codec<T[]> {
  return {
    read(reader) {
      const items: T[] = []
      for (let left = u7.read(reader); left > 0; left--) items.push(item.read(reader))
      return items
    },
    write(out, value) {
      u7.write(out, value.length)
      for (const entry of value) item.write(out, entry)
    },
  }
}

/** Fields one after another, in the order given. */
export function struct<F extends Record<string, Codec<unknown>>>(
  fields: F,
): Codec<{ [K in keyof F]: Infer<F[K]> }> {
  const entries = Object.entries(fields)
  return {
    read: (reader) =>
      Object.fromEntries(entries.map(([name, codec]) => [name, codec.read(reader)])) as {
        [K in keyof F]: Infer<F[K]>
      },
    write(out, value) {
      for (const [name, codec] of entries) codec.write(out, value[name])
    },
  }
}
