import { describe, expect, it } from 'vitest'

import { makeWav } from '@/test/fixtures/wav'
import {
  applyEdit,
  checkEdit,
  clips,
  decodePcm16,
  editedLength,
  mapTrim,
  mapTrimThrough,
  needsDither,
  renderEdits,
  snapToZeroCrossing,
} from '@/lib/wav/edit'
import { readWavInfo } from '@/lib/wav/read'
import type { EditOp, WavInfo } from '@/lib/wav/types'
import { encodeMd7Wav, isCanonicalMd7Wav } from '@/lib/wav/write'

const f32 = (...values: number[]) => Float32Array.from(values)
const plain = (channels: Float32Array[]) => channels.map((channel) => Array.from(channel))
const range = (start: number, end: number) => ({ start, end })

const ramp = () => [f32(0.1, 0.2, 0.3, 0.4, 0.5)]
const stereo = () => [f32(0.1, 0.2, 0.3, 0.4), f32(-0.1, -0.2, -0.3, -0.4)]

const info = (bytes: Uint8Array): WavInfo => {
  const result = readWavInfo(bytes, bytes.length)
  if (result.status !== 'ok') throw new Error('bad fixture')
  return result.info
}

describe('decodePcm16', () => {
  it('reads 16-bit PCM so that encoding without dither gives the same bytes', () => {
    const bytes = encodeMd7Wav([f32(0, 0.5, -0.5, 1, -1)], 48_000, { dither: false })
    const channels = decodePcm16(bytes, info(bytes))
    expect(channels).not.toBeNull()
    expect(encodeMd7Wav(channels!, 48_000, { dither: false })).toEqual(bytes)
  })

  it('splits stereo into planar channels', () => {
    const bytes = encodeMd7Wav(stereo(), 48_000, { dither: false })
    const channels = decodePcm16(bytes, info(bytes))!
    expect(channels).toHaveLength(2)
    expect(channels[0][3]).toBeCloseTo(0.4, 4)
    expect(channels[1][3]).toBeCloseTo(-0.4, 4)
  })

  it('gives null for formats the MD-7 does not play', () => {
    const bytes = makeWav({ bitsPerSample: 24, frames: 4 })
    expect(decodePcm16(bytes, info(bytes))).toBeNull()
  })
})

describe('checkEdit', () => {
  it('accepts a range inside the audio', () => {
    expect(checkEdit(5, { kind: 'silence', range: range(1, 3) })).toBeNull()
    expect(checkEdit(5, { kind: 'reverse' })).toBeNull()
  })

  it('reports empty, outside and fractional ranges', () => {
    expect(checkEdit(5, { kind: 'silence', range: range(2, 2) })).toBe('edit.range-empty')
    expect(checkEdit(5, { kind: 'silence', range: range(3, 1) })).toBe('edit.range-empty')
    expect(checkEdit(5, { kind: 'silence', range: range(0, 6) })).toBe('edit.range-outside')
    expect(checkEdit(5, { kind: 'silence', range: range(-1, 2) })).toBe('edit.range-outside')
    expect(checkEdit(5, { kind: 'silence', range: range(0.5, 2) })).toBe('edit.range-outside')
  })

  it('reports bad levels', () => {
    expect(checkEdit(5, { kind: 'gain', db: Number.NaN })).toBe('edit.value-invalid')
    expect(checkEdit(5, { kind: 'normalise', peakDb: 1 })).toBe('edit.value-invalid')
    expect(checkEdit(5, { kind: 'normalise', peakDb: -1 })).toBeNull()
  })

  it('reports an edit that leaves no audio', () => {
    expect(checkEdit(5, { kind: 'delete', range: range(0, 5) })).toBe('edit.empty')
    expect(checkEdit(0, { kind: 'dc' })).toBe('edit.empty')
  })
})

describe('applyEdit', () => {
  it('crops to the range', () => {
    expect(plain(applyEdit(stereo(), { kind: 'crop', range: range(1, 3) }))).toEqual(
      plain([f32(0.2, 0.3), f32(-0.2, -0.3)]),
    )
  })

  it('deletes the range and joins the sides', () => {
    expect(plain(applyEdit(ramp(), { kind: 'delete', range: range(1, 3) }))).toEqual(
      plain([f32(0.1, 0.4, 0.5)]),
    )
    expect(plain(applyEdit(ramp(), { kind: 'delete', range: range(0, 4) }))).toEqual(
      plain([f32(0.5)]),
    )
  })

  it('silences the range', () => {
    expect(plain(applyEdit(ramp(), { kind: 'silence', range: range(3, 5) }))).toEqual(
      plain([f32(0.1, 0.2, 0.3, 0, 0)]),
    )
  })

  it('applies gain to a range or the whole file, without clipping the floats', () => {
    const [half] = applyEdit(ramp(), { kind: 'gain', db: -20 * Math.log10(2) })
    expect(half[4]).toBeCloseTo(0.25, 6)
    const [part] = applyEdit(ramp(), { kind: 'gain', range: range(0, 1), db: 20 })
    expect(part[0]).toBeCloseTo(1, 6)
    expect(part[1]).toBeCloseTo(0.2, 6)
    const loud = applyEdit(ramp(), { kind: 'gain', db: 12 })
    expect(loud[0][4]).toBeGreaterThan(1)
    expect(clips(loud)).toBe(true)
    expect(clips(ramp())).toBe(false)
  })

  it('normalises the loudest sample of the range across all channels', () => {
    const result = applyEdit(stereo(), { kind: 'normalise', peakDb: 0 })
    expect(result[0][3]).toBeCloseTo(1, 6)
    expect(result[1][3]).toBeCloseTo(-1, 6)
    expect(result[0][0]).toBeCloseTo(0.25, 6)
    const part = applyEdit(ramp(), { kind: 'normalise', range: range(0, 2), peakDb: 0 })
    expect(part[0][1]).toBeCloseTo(1, 6)
    expect(part[0][4]).toBeCloseTo(0.5, 6)
  })

  it('leaves silence alone when normalising', () => {
    expect(plain(applyEdit([f32(0, 0)], { kind: 'normalise', peakDb: 0 }))).toEqual([[0, 0]])
  })

  it('fades in from silence and out to silence', () => {
    const ones = [f32(1, 1, 1, 1, 1)]
    const fadeIn = applyEdit(ones, {
      kind: 'fade',
      range: range(0, 5),
      direction: 'in',
      curve: 'linear',
    })
    expect(plain(fadeIn)).toEqual([[0, 0.25, 0.5, 0.75, 1]])
    const fadeOut = applyEdit(ones, {
      kind: 'fade',
      range: range(2, 5),
      direction: 'out',
      curve: 'equal-power',
    })
    expect(fadeOut[0][0]).toBe(1)
    expect(fadeOut[0][2]).toBeCloseTo(1, 6)
    expect(fadeOut[0][3]).toBeCloseTo(Math.SQRT1_2, 6)
    expect(fadeOut[0][4]).toBeCloseTo(0, 6)
  })

  it('reverses a range or the whole file', () => {
    expect(plain(applyEdit(ramp(), { kind: 'reverse' }))).toEqual(
      plain([f32(0.5, 0.4, 0.3, 0.2, 0.1)]),
    )
    expect(plain(applyEdit(ramp(), { kind: 'reverse', range: range(1, 4) }))).toEqual(
      plain([f32(0.1, 0.4, 0.3, 0.2, 0.5)]),
    )
  })

  it('removes the DC offset of each channel', () => {
    const [left, right] = applyEdit([f32(0.5, 0.7), f32(-0.2, 0)], { kind: 'dc' })
    expect(Array.from(left)).toEqual([expect.closeTo(-0.1, 6), expect.closeTo(0.1, 6)])
    expect(Array.from(right)).toEqual([expect.closeTo(-0.1, 6), expect.closeTo(0.1, 6)])
  })

  it('mixes to mono, and leaves mono as it is', () => {
    expect(plain(applyEdit(stereo(), { kind: 'mono' }))).toEqual([[0, 0, 0, 0]])
    expect(applyEdit(ramp(), { kind: 'mono' })).toHaveLength(1)
  })

  it('never changes its input', () => {
    const input = ramp()
    applyEdit(input, { kind: 'reverse' })
    applyEdit(input, { kind: 'silence', range: range(0, 5) })
    expect(plain(input)).toEqual(plain(ramp()))
  })

  it('throws for an edit checkEdit rejects', () => {
    expect(() => applyEdit(ramp(), { kind: 'crop', range: range(0, 9) })).toThrow(RangeError)
  })
})

describe('renderEdits', () => {
  it('applies edits in order, each in the frames the one before left', () => {
    const ops: EditOp[] = [
      { kind: 'delete', range: range(0, 2) },
      { kind: 'silence', range: range(0, 1) },
    ]
    expect(plain(renderEdits(ramp(), ops))).toEqual(plain([f32(0, 0.4, 0.5)]))
  })

  it('round-trips through the encoder to a canonical MD-7 WAV', () => {
    const ops: EditOp[] = [
      { kind: 'fade', range: range(0, 4), direction: 'out', curve: 'linear' },
      { kind: 'reverse' },
    ]
    const bytes = encodeMd7Wav(renderEdits(stereo(), ops), 48_000, { dither: needsDither(ops) })
    expect(isCanonicalMd7Wav(bytes)).toBe(true)
  })
})

describe('needsDither', () => {
  it('is true only for edits that change levels', () => {
    expect(needsDither([{ kind: 'reverse' }, { kind: 'delete', range: range(0, 1) }])).toBe(false)
    expect(needsDither([{ kind: 'reverse' }, { kind: 'gain', db: 3 }])).toBe(true)
  })
})

describe('mapTrim', () => {
  // A 10-frame file trimmed to [2, 8).
  const trim = range(2, 8)

  it('keeps the trim for edits that keep the length', () => {
    for (const op of [
      { kind: 'silence', range: range(0, 3) },
      { kind: 'gain', db: 3 },
      { kind: 'normalise', peakDb: 0 },
      { kind: 'fade', range: range(0, 3), direction: 'in', curve: 'linear' },
      { kind: 'reverse', range: range(0, 3) },
      { kind: 'dc' },
      { kind: 'mono' },
    ] satisfies EditOp[]) {
      expect(mapTrim(op, 10, trim)).toEqual(trim)
    }
  })

  it('mirrors the trim when the whole file is reversed', () => {
    expect(mapTrim({ kind: 'reverse' }, 10, range(1, 4))).toEqual(range(6, 9))
    expect(mapTrim({ kind: 'reverse' }, 10, range(3, 0))).toEqual(range(0, 7))
  })

  it('moves boundaries after a deleted range left, and clamps those inside it', () => {
    expect(mapTrim({ kind: 'delete', range: range(0, 1) }, 10, trim)).toEqual(range(1, 7))
    expect(mapTrim({ kind: 'delete', range: range(1, 4) }, 10, trim)).toEqual(range(1, 5))
    expect(mapTrim({ kind: 'delete', range: range(9, 10) }, 10, trim)).toEqual(trim)
    expect(mapTrim({ kind: 'delete', range: range(2, 8) }, 10, trim)).toBeNull()
  })

  it('intersects the trim with a crop and shifts it to start at 0', () => {
    expect(mapTrim({ kind: 'crop', range: range(4, 10) }, 10, trim)).toEqual(range(0, 4))
    expect(mapTrim({ kind: 'crop', range: range(0, 5) }, 10, trim)).toEqual(range(2, 0))
    expect(mapTrim({ kind: 'crop', range: range(8, 10) }, 10, trim)).toBeNull()
  })

  it('gives 0/0 after cropping to the trim', () => {
    expect(mapTrim({ kind: 'crop', range: trim }, 10, trim)).toEqual(range(0, 0))
  })

  it('reads and writes an end of 0 as the end of the file', () => {
    expect(mapTrim({ kind: 'delete', range: range(0, 2) }, 10, range(0, 0))).toEqual(range(0, 0))
    expect(mapTrim({ kind: 'delete', range: range(0, 2) }, 10, range(4, 0))).toEqual(range(2, 0))
  })
})

describe('mapTrimThrough', () => {
  it('carries the trim through each edit in its own frames', () => {
    const ops: EditOp[] = [{ kind: 'delete', range: range(0, 2) }, { kind: 'reverse' }]
    // [2, 8) of 10 → [0, 6) of 8 → [2, 8) of 8, which is [2, 0).
    expect(mapTrimThrough(10, ops, range(2, 8))).toEqual({ trim: range(2, 0), reset: false })
  })

  it('resets to the whole file when no trimmed audio is left', () => {
    const ops: EditOp[] = [{ kind: 'delete', range: range(2, 8) }, { kind: 'reverse' }]
    expect(mapTrimThrough(10, ops, range(2, 8))).toEqual({ trim: range(0, 0), reset: true })
  })
})

describe('editedLength', () => {
  it('follows crop and delete', () => {
    expect(editedLength(10, { kind: 'crop', range: range(2, 5) })).toBe(3)
    expect(editedLength(10, { kind: 'delete', range: range(2, 5) })).toBe(7)
    expect(editedLength(10, { kind: 'reverse' })).toBe(10)
  })
})

describe('snapToZeroCrossing', () => {
  // Crosses zero between frames 2 and 3, and between 6 and 7.
  const wave = [f32(0.5, 0.4, 0.1, -0.2, -0.5, -0.3, -0.1, 0.2, 0.6)]

  it('moves to the nearest boundary where the sign changes', () => {
    expect(snapToZeroCrossing(wave, 4)).toBe(3)
    expect(snapToZeroCrossing(wave, 6)).toBe(7)
    expect(snapToZeroCrossing(wave, 3)).toBe(3)
  })

  it('treats the ends of the audio as crossings', () => {
    expect(snapToZeroCrossing(wave, 0)).toBe(0)
    expect(snapToZeroCrossing(wave, 9)).toBe(9)
    expect(snapToZeroCrossing(wave, 20)).toBe(9)
  })

  it('snaps on the mono mix of stereo audio', () => {
    // The left channel crosses at 2, but the mix only at 3.
    const channels = [f32(0.2, 0.1, -0.1, -0.2, -0.3), f32(0.4, 0.4, 0.3, -0.1, -0.2)]
    expect(snapToZeroCrossing(channels, 2)).toBe(3)
  })

  it('stays put when nothing crosses nearby', () => {
    const flat = [new Float32Array(20_000).fill(0.5)]
    expect(snapToZeroCrossing(flat, 10_000)).toBe(10_000)
  })

  it('counts a zero sample as a crossing', () => {
    expect(snapToZeroCrossing([f32(0.5, 0.5, 0, 0.5, 0.5)], 3)).toBe(2)
  })
})
