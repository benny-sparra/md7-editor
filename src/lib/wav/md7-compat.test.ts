import { describe, expect, it } from 'vitest'

import { emptyLoadInfo } from '@/lib/card/parse'
import { validate } from '@/lib/card/validate'
import { md7Playable } from '@/lib/wav/md7-compat'
import { readWavInfo } from '@/lib/wav/read'
import { DEFAULT_INFO, WAV_VARIANTS } from '@/lib/wav/test-variants'
import type { WavInfo } from '@/lib/wav/types'
import { makeWav } from '@/test/fixtures/wav'

const read = (bytes: Uint8Array): WavInfo => {
  const result = readWavInfo(bytes)
  if (result.status !== 'ok') throw new Error(`unreadable: ${result.status}`)
  return result.info
}

/** The `wav.*` codes WP1's card validation reports for one header. */
const validationCodes = (info: WavInfo | null) =>
  validate(emptyLoadInfo(), [], new Map([['samples/a.wav', info]]))
    .filter((issue) => issue.code.startsWith('wav.'))
    .map((issue) => issue.code)

describe('md7Playable', () => {
  it.each(WAV_VARIANTS)('checks $name', ({ options, reasons, probeAccepts }) => {
    expect(md7Playable(read(makeWav(options)))).toEqual({
      ok: reasons.length === 0,
      reasons,
      probeAccepts,
    })
  })

  it.each(WAV_VARIANTS)('agrees with card validation on $name', ({ options }) => {
    const info = read(makeWav(options))
    expect(md7Playable(info).reasons).toEqual(validationCodes(info))
  })

  it('flags files the slot probe accepts but AMY cannot play', () => {
    const silent = WAV_VARIANTS.filter(({ options }) => {
      const result = md7Playable(read(makeWav(options)))
      return result.probeAccepts && !result.ok
    }).map(({ name }) => name)
    expect(silent).toEqual(
      expect.arrayContaining(['extensible 16-bit PCM', 'three channels', 'fmt after data']),
    )
  })

  it('rejects a zero sample rate', () => {
    // Card validation has no rule for this yet (see the PR's follow-ups), so it isn't in the
    // agreement test.
    expect(md7Playable({ ...DEFAULT_INFO, sampleRate: 0 })).toEqual({
      ok: false,
      reasons: ['wav.unreadable'],
      probeAccepts: true,
    })
  })

  it('rejects a header with no channels', () => {
    const info = read(makeWav({ channels: 0 }))
    expect(md7Playable(info)).toEqual({
      ok: false,
      reasons: ['wav.channels', 'wav.no-data'],
      probeAccepts: false,
    })
    expect(md7Playable(info).reasons).toEqual(validationCodes(info))
  })
})
