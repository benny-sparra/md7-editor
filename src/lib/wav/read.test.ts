import { describe, expect, it } from 'vitest'

import { readWavInfo } from '@/lib/wav/read'
import { DEFAULT_INFO, WAV_VARIANTS } from '@/lib/wav/test-variants'
import { makeWav } from '@/test/fixtures/wav'

/** Byte offset of a chunk's id in a file. */
const chunkOffset = (bytes: Uint8Array, id: string) => {
  const text = String.fromCharCode(...bytes)
  return text.indexOf(id, 12)
}

describe('readWavInfo', () => {
  it.each(WAV_VARIANTS)('reads $name', ({ options, info }) => {
    expect(readWavInfo(makeWav(options))).toEqual({
      status: 'ok',
      info: { ...DEFAULT_INFO, ...info },
    })
  })

  it('puts dataOffset at the first sample', () => {
    for (const { options } of WAV_VARIANTS) {
      const bytes = makeWav(options)
      const result = readWavInfo(bytes)
      if (result.status !== 'ok') throw new Error('unreadable')
      expect(result.info.dataOffset).toBe(chunkOffset(bytes, 'data') + 8)
    }
  })

  it('reads a WAV inside a larger buffer', () => {
    const file = makeWav({ channels: 2 })
    const buffer = new Uint8Array(file.length + 10)
    buffer.set(file, 10)
    expect(readWavInfo(buffer.subarray(10))).toMatchObject({ status: 'ok', info: { channels: 2 } })
  })

  it('works from the start of a file only', () => {
    const bytes = makeWav({ frames: 48_000 })
    expect(readWavInfo(bytes.subarray(0, 44))).toEqual(readWavInfo(bytes))
  })

  describe('need-more', () => {
    it('asks for the RIFF header first', () => {
      expect(readWavInfo(new Uint8Array(4))).toEqual({ status: 'need-more', bytes: 12 })
    })

    it('asks for the data chunk header when cut before it', () => {
      const bytes = makeWav()
      const dataAt = chunkOffset(bytes, 'data')
      for (const cut of [dataAt, dataAt + 1, dataAt + 7]) {
        expect(readWavInfo(bytes.subarray(0, cut))).toEqual({
          status: 'need-more',
          bytes: dataAt + 8,
        })
      }
      expect(readWavInfo(bytes.subarray(0, dataAt + 8)).status).toBe('ok')
    })

    it('asks for the whole fmt chunk', () => {
      const bytes = makeWav({ extensible: true })
      expect(readWavInfo(bytes.subarray(0, 30))).toEqual({ status: 'need-more', bytes: 60 })
    })

    it('skips odd-sized chunks with their pad byte', () => {
      const bytes = makeWav({ oddChunk: true })
      const dataAt = chunkOffset(bytes, 'data')
      expect(readWavInfo(bytes.subarray(0, dataAt))).toEqual({
        status: 'need-more',
        bytes: dataAt + 8,
      })
    })

    it('asks for bytes past the samples when fmt comes after data', () => {
      const bytes = makeWav({ fmtAfterData: true })
      const fmtAt = chunkOffset(bytes, 'fmt ')
      expect(readWavInfo(bytes.subarray(0, fmtAt))).toEqual({
        status: 'need-more',
        bytes: fmtAt + 8,
      })
    })
  })

  describe('invalid', () => {
    it('rejects files that are not RIFF/WAVE', () => {
      const bytes = makeWav()
      bytes[8] = 'A'.charCodeAt(0)
      expect(readWavInfo(bytes)).toEqual({ status: 'invalid' })
      expect(readWavInfo(new TextEncoder().encode('not a wav file at all'))).toEqual({
        status: 'invalid',
      })
    })

    it('rejects a file smaller than a RIFF header when the size is known', () => {
      expect(readWavInfo(new Uint8Array(4), 4)).toEqual({ status: 'invalid' })
    })

    it('rejects a short fmt chunk', () => {
      const bytes = makeWav()
      new DataView(bytes.buffer).setUint32(16, 8, true)
      expect(readWavInfo(bytes)).toEqual({ status: 'invalid' })
    })

    it('rejects a complete file with no data chunk', () => {
      const bytes = makeWav().slice(0, 36)
      new DataView(bytes.buffer).setUint32(4, 28, true)
      expect(readWavInfo(bytes)).toEqual({ status: 'invalid' })
      // The file size bounds the walk too.
      expect(readWavInfo(bytes.subarray(0, 36), 36)).toEqual({ status: 'invalid' })
    })

    it('walks past a RIFF size left at 0 by a streaming writer', () => {
      const bytes = makeWav()
      new DataView(bytes.buffer).setUint32(4, 0, true)
      expect(readWavInfo(bytes)).toEqual({ status: 'ok', info: DEFAULT_INFO })
    })
  })
})
