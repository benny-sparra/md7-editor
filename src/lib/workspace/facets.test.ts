import { describe, expect, it } from 'vitest'

import { LIMITS } from '@/lib/card/types'
import type { WavInfo } from '@/lib/wav/types'
import { hasFacet, isOneShot, ONE_SHOT_MAX_SECONDS } from './facets'
import { matchesQuery } from './samples-shared'
import type { LibrarySample, SampleFacet } from './types'

const info = (frames: number, channels = 1, sampleRate = 48_000): WavInfo => ({
  formatTag: 1,
  extensible: false,
  bitsPerSample: 16,
  channels,
  sampleRate,
  frames,
  dataOffset: 44,
  dataBytes: frames * channels * 2,
  fmtBeforeData: true,
})

const sample = (wav: WavInfo, extra: Partial<LibrarySample> = {}): LibrarySample => ({
  id: 'x',
  name: 'x',
  source: { fileName: 'x.wav', info: null },
  md7: { info: wav, bytes: 0 },
  tags: [],
  addedAt: 0,
  ...extra,
})

const facetsOf = (value: LibrarySample) =>
  (['one-shot', 'loop', 'fits-sampler', 'mono', 'stereo', 'edited'] as SampleFacet[]).filter(
    (facet) => hasFacet(value, facet),
  )

describe('facets', () => {
  it('splits one-shots from loops at two seconds', () => {
    const limit = ONE_SHOT_MAX_SECONDS * 48_000
    expect(isOneShot(sample(info(limit - 1)))).toBe(true)
    expect(isOneShot(sample(info(limit)))).toBe(false)
    expect(isOneShot(sample(info(limit - 1, 1, 44_100)))).toBe(false)
    expect(isOneShot(sample(info(100, 1, 0)))).toBe(false)
  })

  it('takes the file’s word over the length', () => {
    expect(isOneShot(sample(info(500_000), { music: { oneShot: true } }))).toBe(true)
    expect(isOneShot(sample(info(100), { music: { oneShot: false } }))).toBe(false)
    expect(isOneShot(sample(info(100), { music: { bpm: 120 } }))).toBe(true)
  })

  it('measures each facet from the MD-7 copy', () => {
    expect(facetsOf(sample(info(100)))).toEqual(['one-shot', 'fits-sampler', 'mono'])
    expect(facetsOf(sample(info(LIMITS.patchSamplerMaxFrames + 1, 2)))).toEqual(['loop', 'stereo'])
    expect(facetsOf(sample(info(LIMITS.patchSamplerMaxFrames, 2)))).toEqual([
      'loop',
      'fits-sampler',
      'stereo',
    ])
    expect(facetsOf(sample(info(100), { derivedFrom: { name: 'Loop', edits: [] } }))).toContain(
      'edited',
    )
  })

  it('filters a query by role and facets', () => {
    const kick = sample(info(100), { role: 'kick' })
    const loop = sample(info(200_000, 2))
    expect(matchesQuery(kick, { role: 'kick' })).toBe(true)
    expect(matchesQuery(kick, { role: 'snare' })).toBe(false)
    expect(matchesQuery(kick, { role: 'none' })).toBe(false)
    expect(matchesQuery(loop, { role: 'none' })).toBe(true)
    expect(matchesQuery(kick, { facets: ['one-shot', 'mono'] })).toBe(true)
    expect(matchesQuery(loop, { facets: ['one-shot'] })).toBe(false)
    expect(matchesQuery(loop, { facets: [] })).toBe(true)
  })
})
