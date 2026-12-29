import { describe, expect, it } from 'vitest'

import { decodePcm16 } from '@/lib/wav/edit'
import { readWavInfo } from '@/lib/wav/read'
import { isCanonicalMd7Wav } from '@/lib/wav/write'
import { nextTakeName, TakeBuffer } from './take'

const samples = (wav: Uint8Array) => {
  const header = readWavInfo(wav, wav.length)
  if (header.status !== 'ok') throw new Error('unreadable')
  return decodePcm16(wav, header.info)!.map((channel) =>
    [...channel].map((value) => Math.round(value * 100) / 100),
  )
}

describe('TakeBuffer', () => {
  it('joins its chunks into a WAV the MD-7 plays as it is', () => {
    const take = new TakeBuffer(2, 48_000)
    take.append([Float32Array.of(0.1, 0.2), Float32Array.of(-0.1, -0.2)])
    take.append([Float32Array.of(0.3), Float32Array.of(-0.3)])
    const wav = take.toWav({ dither: false })

    expect(take.frames).toBe(3)
    expect(isCanonicalMd7Wav(wav)).toBe(true)
    expect(samples(wav)).toEqual([
      [0.1, 0.2, 0.3],
      [-0.1, -0.2, -0.3],
    ])
  })

  it('is full at its longest, and drops what goes past it', () => {
    const take = new TakeBuffer(1, 4, 1)
    take.append([Float32Array.of(0.1, 0.2, 0.3)])
    expect(take.full).toBe(false)
    expect(take.seconds).toBe(0.75)
    take.append([Float32Array.of(0.4, 0.5, 0.6)])
    expect(take.full).toBe(true)
    expect(samples(take.toWav({ dither: false }))).toEqual([[0.1, 0.2, 0.3, 0.4]])
  })
})

describe('nextTakeName', () => {
  it('takes the first free number, ignoring case', () => {
    const name = (number: number) => `Take ${number}`
    expect(nextTakeName([], name)).toBe('Take 1')
    expect(nextTakeName(['take 1', 'Kick', 'Take 3'], name)).toBe('Take 2')
  })
})
