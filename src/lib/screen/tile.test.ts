import { describe, expect, it } from 'vitest'

import { crc32 } from '@/lib/sysex/encoding'
import { decodeTile, encodeRuns, rgb565ToRgb, rgbToRgb565, type Tile } from './tile'

const B = 0x0000
const W = 0xffff

/** A tile at 0,0 holding `data`, with its CRC right. */
const tile = (data: number[], width: number, height: number, extra: Partial<Tile> = {}): Tile => {
  const pixels = Uint8Array.from(data)
  return {
    frame: 0,
    x: 0,
    y: 0,
    width,
    height,
    format: 'runs',
    pixels,
    crc: crc32(pixels),
    ...extra,
  }
}

const pixelsOf = (decoded: ReturnType<typeof decodeTile>) => {
  if (!decoded.ok) throw new Error(decoded.error)
  return [...decoded.pixels]
}
const errorOf = (decoded: ReturnType<typeof decodeTile>) => (decoded.ok ? 'ok' : decoded.error)

/** Black and white, the palette the spec's vectors use. */
const BW = [2, 0, 0, 0xff, 0xff]

describe('decodeTile, format 2', () => {
  it('decodes the spec’s vector: runs, packed pixels and the row above', () => {
    // 3 white; 3 packed: black, white, black; 2 from the row above.
    const decoded = decodeTile(tile([...BW, 0x21, 0xf1, 0x01, 0x00, 0xd1], 4, 2, { x: 8, y: 16 }))
    expect(pixelsOf(decoded)).toEqual([W, W, W, B, W, B, W, B])
  })

  it('decodes long runs and long copies that cross rows', () => {
    // 20 white over two rows of 10, then a copy of 17 + 3 = 20 from above.
    const decoded = decodeTile(tile([...BW, 0xc1, 7, 0xe0, 3], 10, 4))
    expect(pixelsOf(decoded)).toEqual(Array.from({ length: 40 }, () => W))
  })

  it('reads RGB565 little-endian, palette and raw', () => {
    const colour = 0x1234
    const runs = decodeTile(tile([1, 0x34, 0x12, 0x00], 1, 1))
    expect(pixelsOf(runs)).toEqual([colour])
    const raw = decodeTile(tile([0x34, 0x12, 0xff, 0x00], 2, 1, { format: 'rgb565' }))
    expect(pixelsOf(raw)).toEqual([colour, 0x00ff])
  })

  it('decodes what encodeRuns makes', () => {
    let seed = 7
    const random = (limit: number) => (seed = (seed * 48271) % 0x7fffffff) % limit
    const palette = Array.from({ length: 16 }, (_, i) => i * 4099)
    for (let run = 0; run < 50; run++) {
      const width = 1 + random(128)
      const height = 1 + random(16)
      const colours = 1 + random(16)
      // Long runs and repeated rows, as a UI has, with noise.
      const pixels = new Uint16Array(width * height)
      for (let i = 0; i < pixels.length; i++) {
        pixels[i] =
          i >= width && random(4) > 0
            ? pixels[i - width]
            : random(3) > 0 && i > 0
              ? pixels[i - 1]
              : palette[random(colours)]
      }
      const data = encodeRuns(pixels, width)
      expect(pixelsOf(decodeTile(tile([...data], width, height)))).toEqual([...pixels])
    }
  })
})

describe('decodeTile refuses hostile tiles', () => {
  it.each([
    ['no palette', [], 1, 1],
    ['a palette of 0', [0], 1, 1],
    ['a palette of 17', [17, ...Array.from({ length: 34 }, () => 0), 0x00], 1, 1],
    ['a palette cut short', [2, 0, 0, 0xff], 1, 1],
    ['an index outside the palette', [...BW, 0x02], 1, 1],
    ['a long run of an index outside the palette', [...BW, 0xc5, 0], 13, 1],
    ['a packed index outside the palette', [...BW, 0xf0, 0x12], 2, 1],
    ['a run past the tile', [...BW, 0x21], 2, 1],
    ['a long run past the tile', [...BW, 0xc0, 0], 12, 1],
    ['a long run with no length', [...BW, 0xc0], 13, 1],
    ['the row above on the first row', [...BW, 0x00, 0xd0], 2, 1],
    ['a copy past the tile', [...BW, 0x10, 0xd2], 2, 2],
    ['a long copy with no length', [...BW, 0x10, 0xe0], 2, 10],
    ['a long copy past the tile', [...BW, 0x10, 0xe0, 0], 2, 2],
    ['packed pixels cut short', [...BW, 0xf2], 4, 1],
    ['too few codes', [...BW, 0x00], 2, 1],
    ['bytes left over', [...BW, 0x00, 0x00], 1, 1],
  ])('%s', (_, data, width, height) => {
    expect(errorOf(decodeTile(tile(data, width, height)))).toBe('undecodable')
  })

  it('refuses raw pixels of the wrong length', () => {
    expect(errorOf(decodeTile(tile([0, 0, 0], 2, 1, { format: 'rgb565' })))).toBe('undecodable')
  })

  it('refuses a tile that fails its CRC, before decoding it', () => {
    const good = tile([...BW, 0x01], 1, 1)
    expect(errorOf(decodeTile({ ...good, crc: good.crc ^ 1 }))).toBe('bad-crc')
  })

  it.each([
    { x: 0, y: 0, width: 0, height: 1 },
    { x: 0, y: 0, width: 1, height: 0 },
    { x: -1, y: 0, width: 1, height: 1 },
    { x: 427, y: 0, width: 2, height: 1 },
    { x: 0, y: 141, width: 1, height: 2 },
    { x: 0.5, y: 0, width: 1, height: 1 },
  ])('refuses an area outside the screen (%o)', (area) => {
    expect(errorOf(decodeTile(tile([...BW, 0x01], 1, 1, area)))).toBe('bad-area')
  })

  it('leaves the draft format alone', () => {
    expect(errorOf(decodeTile(tile([...BW, 0x01], 1, 1, { format: 'palette' })))).toBe(
      'unsupported-format',
    )
  })

  it('never throws on random bytes', () => {
    let seed = 0x5eed
    const random = (limit: number) => (seed = (seed * 48271) % 0x7fffffff) % limit
    for (let run = 0; run < 3000; run++) {
      const data = Array.from({ length: random(60) }, () => random(256))
      if (run % 2 === 0 && data.length > 0) data[0] = 1 + random(16)
      const width = 1 + random(20)
      const height = 1 + random(8)
      const decoded = decodeTile(tile(data, width, height))
      expect(decoded.ok ? decoded.pixels.length : width * height).toBe(width * height)
    }
  })
})

describe('colours', () => {
  it('turns RGB565 into 8-bit channels and back', () => {
    expect(rgb565ToRgb(0xffff)).toEqual([255, 255, 255])
    expect(rgb565ToRgb(0xf800)).toEqual([255, 0, 0])
    expect(rgb565ToRgb(0x07e0)).toEqual([0, 255, 0])
    expect(rgbToRgb565(255, 255, 255)).toBe(0xffff)
    expect(rgbToRgb565(...rgb565ToRgb(0x1234))).toBe(0x1234)
  })
})
