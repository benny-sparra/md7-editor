/**
 * The screen mirror's tiles (`SCREEN_TILE`, spec §7 in the sound engine's
 * `doc/sysex_implementation.md`): checking one and turning its bytes into RGB565 pixels.
 *
 * Format 2, "runs", is what the firmware sends: a palette of 1–16 RGB565 colours (little-endian),
 * then codes that cover the tile row by row, a code free to cross rows:
 *
 * | Code        | Pixels                                                     |
 * | ----------- | ---------------------------------------------------------- |
 * | `00`–`BF`   | high nibble r, low nibble i: r + 1 of colour i             |
 * | `C0`–`CF` L | 13 + L of colour (low nibble)                              |
 * | `D0`–`DF`   | k + 1 copied from the row above (k the low nibble)         |
 * | `E0`–`EF` L | 17 + (k × 256 + L) copied from the row above               |
 * | `F0`–`FF` … | k + 2 colour indexes follow, two a byte, high nibble first |
 *
 * Format 0 is raw RGB565, little-endian. Format 1 was a draft and is never sent.
 *
 * Every byte is untrusted: a code that runs past the tile or past the data, an index outside the
 * palette, a copy from above on the first row, or bytes left over make the tile `undecodable`.
 */
import { crc32 } from '@/lib/sysex/encoding'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from './tree'

type TileFormat = 'rgb565' | 'palette' | 'runs' | 'objects'

export interface Tile {
  frame: number
  x: number
  y: number
  width: number
  height: number
  format: TileFormat
  pixels: Uint8Array
  crc: number
}

export type TileErrorCode =
  /** Outside the screen, or empty. */
  | 'bad-area'
  | 'bad-crc'
  /** A format this editor doesn't draw. */
  | 'unsupported-format'
  | 'undecodable'

export type DecodedTile = { ok: true; pixels: Uint16Array } | { ok: false; error: TileErrorCode }

const MAX_COLOURS = 16

const fail = (error: TileErrorCode): DecodedTile => ({ ok: false, error })

export const crcMatches = (tile: Tile) => crc32(tile.pixels) === tile.crc

/** Checks a tile's area and CRC, then decodes its pixels, one RGB565 value each, row by row. */
export function decodeTile(tile: Tile): DecodedTile {
  const { x, y, width, height } = tile
  const inside = [x, y, width, height].every(Number.isInteger)
  if (!inside || width < 1 || height < 1 || x < 0 || y < 0) return fail('bad-area')
  if (x + width > SCREEN_WIDTH || y + height > SCREEN_HEIGHT) return fail('bad-area')
  if (!crcMatches(tile)) return fail('bad-crc')
  if (tile.format === 'rgb565') return decodeRaw(tile.pixels, width * height)
  if (tile.format === 'runs') return decodeRuns(tile.pixels, width, height)
  return fail('unsupported-format')
}

function decodeRaw(data: Uint8Array, count: number): DecodedTile {
  if (data.length !== count * 2) return fail('undecodable')
  const out = new Uint16Array(count)
  for (let i = 0; i < count; i++) out[i] = data[2 * i] | (data[2 * i + 1] << 8)
  return { ok: true, pixels: out }
}

function decodeRuns(data: Uint8Array, width: number, height: number): DecodedTile {
  const total = width * height
  const colours = data[0] ?? 0
  if (colours < 1 || colours > MAX_COLOURS || data.length < 1 + 2 * colours) {
    return fail('undecodable')
  }
  const palette = Array.from(
    { length: colours },
    (_, i) => data[1 + 2 * i] | (data[2 + 2 * i] << 8),
  )
  const out = new Uint16Array(total)
  /** Pixels written so far. */
  const done = { at: 0 }
  let i = 1 + 2 * colours

  /** `count` pixels of palette entry `index`; false if they don't fit. */
  const run = (index: number, count: number) => {
    const { at } = done
    if (index >= colours || at + count > total) return false
    out.fill(palette[index], at, at + count)
    done.at += count
    return true
  }
  /** `count` pixels copied from the row above; false on the first row or past the end. */
  const above = (count: number) => {
    const { at } = done
    if (at < width || at + count > total) return false
    // One at a time: a copy longer than a row reads pixels it has just written.
    for (let p = at; p < at + count; p++) out[p] = out[p - width]
    done.at += count
    return true
  }

  while (done.at < total) {
    if (i >= data.length) return fail('undecodable')
    const code = data[i++]
    const low = code & 0x0f
    let fits: boolean
    if (code < 0xc0) {
      fits = run(low, (code >> 4) + 1)
    } else if (code < 0xd0) {
      if (i >= data.length) return fail('undecodable')
      fits = run(low, 13 + data[i++])
    } else if (code < 0xe0) {
      fits = above(low + 1)
    } else if (code < 0xf0) {
      if (i >= data.length) return fail('undecodable')
      fits = above(17 + ((low << 8) | data[i++]))
    } else {
      const count = low + 2
      const bytes = (count + 1) >> 1
      if (i + bytes > data.length) return fail('undecodable')
      fits = true
      for (let j = 0; j < count && fits; j++) {
        const byte = data[i + (j >> 1)]
        fits = run(j % 2 === 0 ? byte >> 4 : byte & 0x0f, 1)
      }
      i += bytes
    }
    if (!fits) return fail('undecodable')
  }
  // Bytes left over mean the tile isn't what its header says.
  return i === data.length ? { ok: true, pixels: out } : fail('undecodable')
}

/**
 * Encodes pixels as format 2, for the fake MD-7 and tests. It is simple rather than small: runs
 * of one colour and copies of whole rows, which is enough to check the decoder against.
 */
export function encodeRuns(pixels: Uint16Array, width: number): Uint8Array {
  const palette = [...new Set(pixels)]
  if (palette.length > MAX_COLOURS) throw new RangeError('more than 16 colours')
  const out = [palette.length]
  for (const colour of palette) out.push(colour & 0xff, colour >> 8)
  let at = 0
  while (at < pixels.length) {
    let same = 0
    if (at >= width) {
      while (at + same < pixels.length && pixels[at + same] === pixels[at + same - width]) same++
    }
    if (same >= 17) {
      const count = Math.min(same, 4112) - 17
      out.push(0xe0 | (count >> 8), count & 0xff)
      at += count + 17
      continue
    }
    const colour = pixels[at]
    let length = 1
    while (at + length < pixels.length && pixels[at + length] === colour && length < 268) length++
    const index = palette.indexOf(colour)
    if (length <= 12) out.push(((length - 1) << 4) | index)
    else out.push(0xc0 | index, length - 13)
    at += length
  }
  return Uint8Array.from(out)
}

/** RGB565 to 8-bit red, green and blue, as an LCD shows it. */
export function rgb565ToRgb(value: number): [number, number, number] {
  const r = (value >> 11) & 0x1f
  const g = (value >> 5) & 0x3f
  const b = value & 0x1f
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)]
}

export function rgbToRgb565(r: number, g: number, b: number): number {
  return ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
}
