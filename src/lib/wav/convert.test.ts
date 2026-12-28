import { afterEach, describe, expect, it, vi } from 'vitest'

import { convertToMd7 } from '@/lib/wav/convert'
import { isCanonicalMd7Wav } from '@/lib/wav/write'
import { makeAiff } from '@/test/fixtures/aiff'
import { makeWav } from '@/test/fixtures/wav'

/** A stand-in for Web Audio: decodes to `decoded` channels at the context's rate. */
function stubWebAudio(decoded: Float32Array[] | Error, decodedRate?: number) {
  const contexts: { channels: number; frames: number; sampleRate: number }[] = []
  const buffer = (channels: Float32Array[], sampleRate: number) => ({
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
    getChannelData: (index: number) => channels[index],
  })
  const rendered: Float32Array[][] = []
  class FakeOfflineAudioContext {
    readonly destination = {}
    readonly channels: number
    readonly sampleRate: number
    readonly frames: number
    constructor(channels: number, frames: number, sampleRate: number) {
      this.channels = channels
      this.sampleRate = sampleRate
      this.frames = frames
      contexts.push({ channels, frames, sampleRate })
    }
    decodeAudioData(input: ArrayBuffer) {
      expect(input).toBeInstanceOf(ArrayBuffer)
      if (decoded instanceof Error) return Promise.reject(decoded)
      return Promise.resolve(buffer(decoded, decodedRate ?? this.sampleRate))
    }
    createBuffer(channels: number, frames: number, sampleRate: number) {
      if (sampleRate < 3_000) throw new DOMException('rate', 'NotSupportedError')
      const data = Array.from({ length: channels }, () => new Float32Array(frames))
      rendered.push(data)
      return { getChannelData: (index: number) => data[index] }
    }
    createBufferSource() {
      return { buffer: null, connect: () => {}, start: () => {} }
    }
    startRendering() {
      if (decoded instanceof Error) throw decoded
      const resampled = Array.from({ length: this.channels }, () =>
        new Float32Array(this.frames).fill(0.25),
      )
      return Promise.resolve(buffer(resampled, this.sampleRate))
    }
  }
  vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext)
  return Object.assign(contexts, { rendered })
}

const input = (sampleRate = 48_000) => makeWav({ sampleRate }).buffer as ArrayBuffer

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('convertToMd7', () => {
  it('reports when there is no Web Audio', async () => {
    expect(await convertToMd7(input())).toEqual({ status: 'error', code: 'no-web-audio' })
  })

  it('reports decode failures', async () => {
    stubWebAudio(new Error('EncodingError'))
    expect(await convertToMd7(new ArrayBuffer(8))).toEqual({
      status: 'error',
      code: 'decode-failed',
    })
  })

  it('writes a canonical 48 kHz WAV, keeping stereo', async () => {
    const contexts = stubWebAudio([Float32Array.of(0.5, -0.5), Float32Array.of(0.25, 0)])
    const result = await convertToMd7(input(44_100), { dither: false })
    expect(contexts[0].sampleRate).toBe(48_000)
    if (result.status !== 'ok') throw new Error(result.code)
    expect(result.info).toMatchObject({ sampleRate: 48_000, channels: 2, frames: 2 })
    expect(isCanonicalMd7Wav(result.bytes)).toBe(true)
  })

  it('keeps a 44.1 kHz WAV at 44.1 kHz when asked', async () => {
    const contexts = stubWebAudio([Float32Array.of(0.5)])
    const result = await convertToMd7(input(44_100), { keep44100: true })
    expect(contexts[0].sampleRate).toBe(44_100)
    expect(result).toMatchObject({ status: 'ok', info: { sampleRate: 44_100 } })
  })

  it('resamples to 48 kHz when the option is set but the source is not 44.1 kHz', async () => {
    stubWebAudio([Float32Array.of(0.5)])
    const fromWav = await convertToMd7(input(22_050), { keep44100: true })
    expect(fromWav).toMatchObject({ status: 'ok', info: { sampleRate: 48_000 } })
    const fromOther = await convertToMd7(new ArrayBuffer(16), { keep44100: true })
    expect(fromOther).toMatchObject({ status: 'ok', info: { sampleRate: 48_000 } })
  })

  it('resamples through an OfflineAudioContext if decoding kept another rate', async () => {
    const contexts = stubWebAudio([new Float32Array(441)], 44_100)
    const result = await convertToMd7(input())
    expect(contexts[1]).toEqual({ channels: 1, frames: 480, sampleRate: 48_000 })
    expect(result).toMatchObject({ status: 'ok', info: { frames: 480, sampleRate: 48_000 } })
  })

  it('mixes to mono, trims silence and normalises', async () => {
    stubWebAudio([Float32Array.of(0, 0.25, -0.25, 0), Float32Array.of(0, 0.25, 0.25, 0)])
    const result = await convertToMd7(input(), {
      mono: true,
      trimSilence: true,
      normalise: true,
      dither: false,
    })
    if (result.status !== 'ok') throw new Error(result.code)
    expect(result.info).toMatchObject({ channels: 1, frames: 1 })
    expect(new DataView(result.bytes.buffer).getInt16(44, true)).toBe(32_767)
  })

  it('always mixes more than two channels to mono', async () => {
    stubWebAudio([Float32Array.of(0.3), Float32Array.of(0.3), Float32Array.of(0.3)])
    const result = await convertToMd7(input())
    expect(result).toMatchObject({ status: 'ok', info: { channels: 1 } })
  })

  describe('AIFF, which Chromium cannot decode', () => {
    const aiff = (samples: number[], sampleRate: number, compression?: string) =>
      makeAiff({
        samples: [Float32Array.from(samples)],
        sampleRate,
        ...(compression ? { compression } : {}),
      }).buffer as ArrayBuffer

    it('decodes it without Web Audio decoding when it is already 48 kHz', async () => {
      const contexts = stubWebAudio(new Error('EncodingError'))
      const result = await convertToMd7(aiff([0.5, -0.5], 48_000), { dither: false })
      expect(contexts).toHaveLength(0)
      if (result.status !== 'ok') throw new Error(result.code)
      expect(result.info).toMatchObject({ sampleRate: 48_000, channels: 1, frames: 2 })
      expect(new DataView(result.bytes.buffer).getInt16(44, true)).toBe(16_384)
    })

    it('resamples it to 48 kHz through Web Audio', async () => {
      const contexts = stubWebAudio([])
      const result = await convertToMd7(aiff([0.5, 0.25], 44_100))
      expect([...contexts]).toEqual([{ channels: 1, frames: 3, sampleRate: 48_000 }])
      expect([...contexts.rendered[0][0]]).toEqual([0.5, 0.25])
      expect(result).toMatchObject({ status: 'ok', info: { sampleRate: 48_000, frames: 3 } })
    })

    it('keeps a 44.1 kHz AIFF at 44.1 kHz when asked', async () => {
      const contexts = stubWebAudio([])
      const result = await convertToMd7(aiff([0.5], 44_100), { keep44100: true })
      expect(contexts).toHaveLength(0)
      expect(result).toMatchObject({ status: 'ok', info: { sampleRate: 44_100 } })
    })

    it('reports compressed AIFF-C and rates Web Audio refuses as decode failures', async () => {
      stubWebAudio([])
      for (const file of [aiff([0.5], 48_000, 'ulaw'), aiff([0.5], 2_000)]) {
        expect(await convertToMd7(file)).toEqual({ status: 'error', code: 'decode-failed' })
      }
    })
  })

  it('reports a file that trims to nothing', async () => {
    stubWebAudio([new Float32Array(10)])
    expect(await convertToMd7(input(), { trimSilence: true })).toEqual({
      status: 'error',
      code: 'empty',
    })
  })
})
