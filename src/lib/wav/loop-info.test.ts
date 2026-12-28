import { describe, expect, it } from 'vitest'

import { bascChunk, makeAiff } from '@/test/fixtures/aiff'
import { acidChunk, makeWav, smplChunk } from '@/test/fixtures/wav'
import { cleanBpm, readLoopInfo } from './loop-info'

const wav = (...chunks: { id: string; bytes: ArrayLike<number> }[]) =>
  readLoopInfo(makeWav({ chunks }))

/** An AIFF of `seconds` at 8 kHz with a `basc` chunk. */
const aiff = (seconds: number, basc: Parameters<typeof bascChunk>[0]) =>
  makeAiff({
    samples: [new Float32Array(seconds * 8000)],
    sampleRate: 8000,
    chunks: [bascChunk(basc)],
  })

describe('cleanBpm', () => {
  it.each([
    [95.9984, 96],
    [93.456, 93.46],
    [20, 20],
    [300, 300],
    [19.9, undefined],
    [300.1, undefined],
    [17_640, undefined],
    [0, undefined],
    [-120, undefined],
    [NaN, undefined],
    [Infinity, undefined],
  ])('takes %d as %s', (bpm, expected) => {
    expect(cleanBpm(bpm)).toBe(expected)
  })
})

describe('readLoopInfo on a WAV', () => {
  it('reads the tempo and root note of an acid loop, which gives no scale', () => {
    expect(wav(acidChunk({ bpm: 93.5, beats: 16, root: 57 }))).toEqual({
      bpm: 93.5,
      key: { tonic: 9 },
      oneShot: false,
    })
  })

  it('ignores the root note when its flag is off', () => {
    expect(wav(acidChunk({ bpm: 120 }))).toEqual({ bpm: 120, oneShot: false })
  })

  it('takes no tempo from a one-shot, which only has its tool’s default', () => {
    expect(wav(acidChunk({ bpm: 120, oneShot: true, root: 50 }))).toEqual({
      key: { tonic: 2 },
      oneShot: true,
    })
  })

  it('does not call a chunk with no beats a loop', () => {
    expect(wav(acidChunk({ bpm: 0, beats: 0 }))).toEqual({})
  })

  it('ignores a chunk whose flags were never filled in', () => {
    expect(wav(acidChunk({ flags: 99_941_264, bpm: 120 }))).toEqual({})
  })

  it.each([NaN, Infinity, -Infinity, -120, 0, 17_640, 3e38])('leaves out a tempo of %d', (bpm) => {
    expect(wav(acidChunk({ bpm }))).toEqual({ oneShot: false })
  })

  it('leaves out a root note outside MIDI', () => {
    expect(wav(acidChunk({ root: 65_535 }))).toEqual({ bpm: 120, oneShot: false })
  })

  it('takes the key from smpl, but not the note writers put there by default', () => {
    expect(wav(smplChunk(69))).toEqual({ key: { tonic: 9 } })
    for (const note of [0, 60, 128, 0xffff_ffff]) expect(wav(smplChunk(note))).toEqual({})
  })

  it('prefers the key in acid to the one in smpl', () => {
    expect(wav(smplChunk(69), acidChunk({ root: 50 })).key).toEqual({ tonic: 2 })
    expect(wav(smplChunk(69), acidChunk()).key).toEqual({ tonic: 9 })
  })

  it('finds chunks after odd-sized ones, and takes the first of two', () => {
    const odd = { id: 'junk', bytes: [1, 2, 3] }
    expect(wav(odd, acidChunk({ bpm: 90 }), acidChunk({ bpm: 100 })).bpm).toBe(90)
  })

  it('ignores chunks too short to hold their fields', () => {
    expect(wav({ id: 'acid', bytes: acidChunk().bytes.subarray(0, 23) })).toEqual({})
    expect(wav({ id: 'smpl', bytes: [1, 2, 3, 4] })).toEqual({})
    expect(wav({ id: 'acid', bytes: [] })).toEqual({})
  })

  it('reads nothing from a chunk that claims more than the file holds', () => {
    const bytes = makeWav({ chunks: [acidChunk()] })
    new DataView(bytes.buffer).setUint32(bytes.length - 28, 0xffff_ffff, true)
    expect(readLoopInfo(bytes)).toEqual({})
  })
})

describe('readLoopInfo on an AIFF', () => {
  it('works out the tempo from the beats and the length', () => {
    expect(readLoopInfo(aiff(4, { beats: 8, root: 57, scale: 1 }))).toEqual({
      bpm: 120,
      key: { tonic: 9, minor: true },
      oneShot: false,
    })
    expect(readLoopInfo(aiff(4, { beats: 6, root: 48, scale: 2 }))).toEqual({
      bpm: 90,
      key: { tonic: 0, minor: false },
      oneShot: false,
    })
  })

  it.each([3, 4, 0, 99])('leaves the scale out when it is %d', (scale) => {
    expect(readLoopInfo(aiff(4, { beats: 8, root: 50, scale })).key).toEqual({ tonic: 2 })
  })

  it('takes a root of 0 or 65535 as not set', () => {
    for (const root of [0, 65_535]) {
      expect(readLoopInfo(aiff(4, { beats: 8, root }))).toEqual({ bpm: 120, oneShot: false })
    }
  })

  it('takes no tempo from a one-shot', () => {
    expect(readLoopInfo(aiff(4, { beats: 8, kind: 2 }))).toEqual({ oneShot: true })
  })

  it.each([0, 1, 0xffff_ffff])('leaves out the tempo %d beats in 4 seconds would give', (beats) => {
    expect(readLoopInfo(aiff(4, { beats }))).toEqual({ oneShot: false })
  })

  it('leaves out the tempo when the length makes no sense', () => {
    expect(readLoopInfo(aiff(0, { beats: 8 }))).toEqual({ oneShot: false })
    const rateless = aiff(4, { beats: 8 })
    rateless.fill(0, 28, 38)
    expect(readLoopInfo(rateless)).toEqual({ oneShot: false })
    rateless.fill(0xff, 28, 38)
    expect(readLoopInfo(rateless)).toEqual({ oneShot: false })
  })
})

describe('readLoopInfo on damaged files', () => {
  it('never throws, wherever a file is cut off', () => {
    const files = [
      makeWav({ frames: 4, chunks: [smplChunk(57), acidChunk({ root: 57 })] }),
      makeAiff({ samples: [new Float32Array(4)], chunks: [bascChunk({ beats: 4 })] }),
    ]
    for (const file of files) {
      for (let length = 0; length < file.length; length++) {
        expect(() => readLoopInfo(file.subarray(0, length))).not.toThrow()
      }
      expect(readLoopInfo(file.subarray(0, file.length - 1)).bpm).toBeUndefined()
    }
  })

  it('gives up on a file of endless empty chunks', () => {
    const junk = Array.from({ length: 5000 }, () => ({ id: 'junk', bytes: [] }))
    expect(readLoopInfo(makeWav({ chunks: [...junk, acidChunk()] }))).toEqual({})
    expect(readLoopInfo(makeWav({ chunks: [...junk.slice(0, 100), acidChunk()] })).bpm).toBe(120)
  })

  it('reads nothing from other formats', () => {
    expect(readLoopInfo(new TextEncoder().encode('ID3 not a wave at all'))).toEqual({})
  })
})
