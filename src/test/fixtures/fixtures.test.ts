import { describe, expect, it } from 'vitest'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { LIMITS, MANIFEST_PATH } from '@/lib/card/types'
import {
  brokenCard,
  emptyCard,
  firmwareExampleCard,
  oversizedManifestCard,
  typicalCard,
} from './cards'
import { cjsonPrint } from './cjson'
import { makeWav, md7Wav } from './wav'

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const ascii = (bytes: Uint8Array, offset: number) =>
  String.fromCharCode(...bytes.subarray(offset, offset + 4))

function chunkIds(bytes: Uint8Array): string[] {
  const ids: string[] = []
  let offset = 12
  while (offset + 8 <= bytes.length) {
    const size = view(bytes).getUint32(offset + 4, true)
    ids.push(ascii(bytes, offset))
    offset += 8 + size + (size % 2)
  }
  return ids
}

describe('makeWav', () => {
  it('writes the canonical 44-byte MD-7 header by default', () => {
    const wav = md7Wav(100)
    const data = view(wav)
    expect(ascii(wav, 0)).toBe('RIFF')
    expect(data.getUint32(4, true)).toBe(wav.length - 8)
    expect(ascii(wav, 8)).toBe('WAVE')
    expect(data.getUint16(20, true)).toBe(1)
    expect(data.getUint16(22, true)).toBe(1)
    expect(data.getUint32(24, true)).toBe(48_000)
    expect(data.getUint16(34, true)).toBe(16)
    expect(ascii(wav, 36)).toBe('data')
    expect(data.getUint32(40, true)).toBe(200)
    expect(wav.length).toBe(44 + 200)
  })

  it('writes an extensible header with the sub-format GUID', () => {
    const wav = makeWav({ extensible: true })
    const data = view(wav)
    expect(data.getUint32(16, true)).toBe(40)
    expect(data.getUint16(20, true)).toBe(0xfffe)
    expect(data.getUint16(44, true)).toBe(1)
  })

  it('pads odd chunks and can put fmt after data', () => {
    expect(chunkIds(makeWav({ oddChunk: true }))).toEqual(['fmt ', 'LIST', 'data'])
    expect(chunkIds(makeWav({ fmtAfterData: true }))).toEqual(['data', 'fmt '])
    const odd = makeWav({ bitsPerSample: 8, frames: 3 })
    expect(chunkIds(odd)).toEqual(['fmt ', 'data'])
    expect(odd.length % 2).toBe(0)
  })
})

describe('cjsonPrint', () => {
  it('matches cJSON formatted output', () => {
    expect(
      cjsonPrint({ version: 3, kit: [1, 2], slots: [{ a: 1, p: { m: 'x' } }], e: [], o: {} }),
    ).toBe(
      '{\n\t"version":\t3,\n\t"kit":\t[1, 2],\n\t"slots":\t[{\n\t\t\t"a":\t1,\n\t\t\t"p":\t{\n\t\t\t\t"m":\t"x"\n\t\t\t}\n\t\t}],\n\t"e":\t[],\n\t"o":\t{\n\t}\n}',
    )
  })

  it('escapes strings like cJSON', () => {
    expect(cjsonPrint('a"b\\c\n\u0001')).toBe('"a\\"b\\\\c\\n\\u0001"')
  })
})

describe('card fixtures', () => {
  const manifestOf = async (files: [string, Uint8Array | string][]) =>
    new TextDecoder().decode(await new MemoryCardStore(files).read(MANIFEST_PATH))

  it('has an empty card', () => {
    expect(emptyCard().files).toEqual([])
  })

  it('prints the firmware example manifest in firmware field order', async () => {
    const manifest = JSON.parse(await manifestOf(firmwareExampleCard().files))
    expect(Object.keys(manifest)).toEqual(['version', 'trim_unit', 'kit', 'slots'])
    expect(manifest.kit).toHaveLength(13)
    expect(Object.keys(manifest.slots[0])).toEqual([
      'slot',
      'file',
      'start',
      'end',
      'sample_rate_hz',
      'channels',
      'frames',
      'duration_ms',
      'pitch',
    ])
    expect(manifest.slots[1]).toMatchObject({
      file: 'MIC_TAKE_03.WAV',
      frames: 144_000,
      duration_ms: 3000,
      pitch: { mode: 'key-track', base_note: 62, fine_cents: -15 },
    })
  })

  it('keeps every typical-card slot consistent with its WAV', async () => {
    const card = typicalCard()
    const store = new MemoryCardStore(card.files)
    const manifest = JSON.parse(await manifestOf(card.files))
    for (const slot of manifest.slots) {
      const wav = await store.read(slot.file)
      const data = view(wav)
      expect(data.getUint16(22, true)).toBe(slot.channels)
      expect(data.getUint32(24, true)).toBe(slot.sample_rate_hz)
      expect(data.getUint32(40, true)).toBe(slot.frames * slot.channels * 2)
    }
  })

  it('points every broken-card trigger at something on the card', async () => {
    const card = brokenCard()
    const store = new MemoryCardStore(card.files)
    const manifest = await manifestOf(card.files)
    const missing: string[] = []
    for (const [code, where] of Object.entries(card.triggers)) {
      const found =
        typeof where === 'number'
          ? manifest.includes(`"slot":\t${where}`)
          : await store.exists(where)
      if (!found) missing.push(code)
    }
    expect(missing).toEqual([])
    expect((await store.list('crowded')).length).toBeGreaterThan(LIMITS.folderMaxEntries)
  })

  it('makes a manifest over the size limit', async () => {
    const manifest = await manifestOf(oversizedManifestCard().files)
    expect(new TextEncoder().encode(manifest).length).toBeGreaterThan(LIMITS.manifestMaxBytes)
  })
})
