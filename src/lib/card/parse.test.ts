import { describe, expect, it } from 'vitest'

import { emptyLoadInfo, parseLoadInfo } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { KIT_EMPTY, LIMITS, MANIFEST_PATH, type Issue, type SlotRecord } from '@/lib/card/types'
import {
  brokenCard,
  firmwareExampleCard,
  firmwareManifest,
  oversizedManifestCard,
  typicalCard,
  type CardFixture,
} from '@/test/fixtures/cards'
import { cjsonPrint } from '@/test/fixtures/cjson'

const manifestOf = (card: CardFixture) => {
  const file = card.files.find(([path]) => path === MANIFEST_PATH)
  if (!file || typeof file[1] !== 'string') throw new Error('no manifest')
  return file[1]
}

const codes = (issues: Issue[]) => issues.map((issue) => issue.code)

const slotJson = (extra: Record<string, unknown> = {}) => ({
  slot: 258,
  file: 'kick.wav',
  start: 0,
  end: 0,
  sample_rate_hz: 48_000,
  channels: 1,
  frames: 4800,
  duration_ms: 100,
  pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
  ...extra,
})

const manifest = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 3,
    trim_unit: 'frames',
    kit: Array.from({ length: 13 }, () => KIT_EMPTY),
    slots: [slotJson()],
    ...extra,
  })

describe('parseLoadInfo', () => {
  it.each([firmwareExampleCard(), typicalCard()])(
    'round-trips the $name manifest byte for byte',
    (card) => {
      const text = manifestOf(card)
      const { info, issues } = parseLoadInfo(text)
      expect(issues).toEqual([])
      expect(serialiseLoadInfo(info)).toBe(text)
    },
  )

  it('reads a clean manifest without issues', () => {
    const { info, issues } = parseLoadInfo(manifest())
    expect(issues).toEqual([])
    expect(info.slots).toHaveLength(1)
    expect(info.slots[0].file).toBe('kick.wav')
  })

  it('returns an empty manifest for invalid JSON', () => {
    const { info, issues } = parseLoadInfo('{"version":3')
    expect(info).toEqual(emptyLoadInfo())
    expect(codes(issues)).toEqual(['manifest.invalid-json'])
  })

  it.each(['', '[]', '3', 'null'])('treats %j as invalid', (text) => {
    expect(codes(parseLoadInfo(text).issues)).toEqual(['manifest.invalid-json'])
  })

  it('returns an empty manifest when the file is over the size limit', () => {
    const { info, issues } = parseLoadInfo(manifestOf(oversizedManifestCard()))
    expect(info).toEqual(emptyLoadInfo())
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'manifest.too-large',
        severity: 'error',
        data: expect.objectContaining({ limit: LIMITS.manifestMaxBytes }),
      }),
    ])
  })

  it('measures the size limit in UTF-8 bytes', () => {
    const base = manifest()
    // Each "é" is two bytes, so this is under the limit in characters but over it in bytes.
    const pad = 'é'.repeat((LIMITS.manifestMaxBytes - base.length) / 2 + 1)
    const text = base.replace('kick.wav', `${pad}kick.wav`)
    expect(text.length).toBeLessThanOrEqual(LIMITS.manifestMaxBytes)
    expect(codes(parseLoadInfo(text).issues)).toEqual(['manifest.too-large'])
  })

  it('defaults missing optional fields and reports them', () => {
    const { info, issues } = parseLoadInfo(
      JSON.stringify({ slots: [{ slot: 258, file: 'old.wav', start: 10 }] }),
    )
    expect(info.kit).toEqual(emptyLoadInfo().kit)
    expect(info.slots[0]).toEqual({
      slot: 258,
      file: 'old.wav',
      start: 10,
      end: 0,
      sample_rate_hz: 0,
      channels: 0,
      frames: 0,
      duration_ms: 0,
      pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
    })
    expect(issues).toEqual([
      expect.objectContaining({ code: 'manifest.field-defaulted', data: { fields: 'kit' } }),
      expect.objectContaining({
        code: 'manifest.field-defaulted',
        slot: 258,
        data: { fields: 'end,sample_rate_hz,channels,frames,duration_ms,pitch' },
      }),
    ])
  })

  it('defaults missing pitch members one by one', () => {
    const { info, issues } = parseLoadInfo(manifest({ slots: [slotJson({ pitch: {} })] }))
    expect(info.slots[0].pitch).toEqual({ mode: 'original', base_note: 60, fine_cents: 0 })
    expect(issues[0].data).toEqual({ fields: 'pitch.mode,pitch.base_note,pitch.fine_cents' })
  })

  it('treats a missing slots array as empty', () => {
    const { info, issues } = parseLoadInfo(JSON.stringify({ kit: [] }))
    expect(info.slots).toEqual([])
    expect(issues).toContainEqual(
      expect.objectContaining({ code: 'manifest.field-defaulted', data: { fields: 'slots' } }),
    )
  })

  it('skips non-numeric kit entries without using up a key', () => {
    const kit = [258, 'oops', null, 259, ...Array.from({ length: 11 }, () => KIT_EMPTY)]
    const { info, issues } = parseLoadInfo(manifest({ kit }))
    expect(info.kit.slice(0, 3)).toEqual([258, 259, KIT_EMPTY])
    expect(info.kit).toHaveLength(13)
    expect(codes(issues)).toEqual(['kit.invalid-entry', 'kit.invalid-entry'])
  })

  it('pads a short kit and cuts a long one', () => {
    const short = parseLoadInfo(manifest({ kit: [258] }))
    expect(short.info.kit).toEqual([258, ...Array.from({ length: 12 }, () => KIT_EMPTY)])
    expect(short.issues).toEqual([
      expect.objectContaining({ code: 'kit.wrong-length', data: { expected: 13, actual: 1 } }),
    ])
    const long = parseLoadInfo(manifest({ kit: Array.from({ length: 15 }, () => 258) }))
    expect(long.info.kit).toHaveLength(13)
    expect(codes(long.issues)).toEqual(['kit.wrong-length'])
  })

  it('turns kit values outside the slot range into 65535', () => {
    const kit = [999, 257, 360, 258, ...Array.from({ length: 9 }, () => KIT_EMPTY)]
    const { info, issues } = parseLoadInfo(manifest({ kit }))
    expect(info.kit.slice(0, 4)).toEqual([KIT_EMPTY, KIT_EMPTY, KIT_EMPTY, 258])
    expect(issues.map((issue) => issue.data?.value)).toEqual([999, 257, 360])
  })

  it('skips out-of-range slots', () => {
    const { info, issues } = parseLoadInfo(
      manifest({ slots: [slotJson({ slot: 257 }), slotJson({ slot: 360 }), slotJson()] }),
    )
    expect(info.slots.map((slot) => slot.slot)).toEqual([258])
    expect(issues.map((issue) => [issue.code, issue.slot])).toEqual([
      ['slot.out-of-range', 257],
      ['slot.out-of-range', 360],
    ])
  })

  it('skips slot records without a slot number or file', () => {
    const { info, issues } = parseLoadInfo(
      manifest({ slots: [slotJson({ slot: '258' }), slotJson({ file: 7 }), 'x', slotJson()] }),
    )
    expect(info.slots).toHaveLength(1)
    expect(issues.map((issue) => issue.data?.index)).toEqual([0, 1, 2])
    expect(new Set(codes(issues))).toEqual(new Set(['slot.invalid-record']))
  })

  it('keeps the last of duplicate slots', () => {
    const { info, issues } = parseLoadInfo(
      manifest({ slots: [slotJson({ file: 'first.wav' }), slotJson({ file: 'second.wav' })] }),
    )
    expect(info.slots).toEqual([expect.objectContaining({ file: 'second.wav' })])
    expect(issues).toEqual([expect.objectContaining({ code: 'slot.duplicate', slot: 258 })])
  })

  it('sorts slots by number', () => {
    const { info } = parseLoadInfo(
      manifest({ slots: [slotJson({ slot: 300 }), slotJson({ slot: 259 })] }),
    )
    expect(info.slots.map((slot) => slot.slot)).toEqual([259, 300])
  })

  it('reads key-track and turns unknown pitch modes into original', () => {
    const { info, issues } = parseLoadInfo(
      manifest({
        slots: [
          slotJson({ pitch: { mode: 'key-track', base_note: 72, fine_cents: -5 } }),
          slotJson({ slot: 259, pitch: { mode: 'bend', base_note: 60, fine_cents: 0 } }),
        ],
      }),
    )
    expect(info.slots[0].pitch).toEqual({ mode: 'key-track', base_note: 72, fine_cents: -5 })
    expect(info.slots[1].pitch.mode).toBe('original')
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'slot.pitch-mode-unknown',
        slot: 259,
        data: { value: 'bend' },
      }),
    ])
  })

  it('cuts file to the field limit', () => {
    const long = `${'a/'.repeat(70)}x.wav`
    const { info, issues } = parseLoadInfo(manifest({ slots: [slotJson({ file: long })] }))
    expect(info.slots[0].file).toBe(long.slice(0, LIMITS.fileFieldMaxChars))
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'slot.file-truncated',
        slot: 258,
        data: { limit: LIMITS.fileFieldMaxChars, actual: long.length },
      }),
    ])
    const exact = 'a'.repeat(LIMITS.fileFieldMaxChars)
    expect(parseLoadInfo(manifest({ slots: [slotJson({ file: exact })] })).issues).toEqual([])
  })

  it('cuts file mid-character like strncpy, leaving U+FFFD', () => {
    const file = `${'a'.repeat(119)}é.wav`
    const { info, issues } = parseLoadInfo(manifest({ slots: [slotJson({ file })] }))
    expect(info.slots[0].file).toBe(`${'a'.repeat(119)}�`)
    expect(codes(issues)).toEqual(['slot.file-truncated'])
  })

  it('reads a manifest with trailing text, as cJSON does', () => {
    const { info, issues } = parseLoadInfo(`${manifest()}\n// saved by hand`)
    expect(info.slots).toHaveLength(1)
    expect(issues).toEqual([
      { code: 'manifest.trailing-text', severity: 'warning', path: MANIFEST_PATH },
    ])
  })

  it('flags JSON only cJSON accepts', () => {
    const { info, issues } = parseLoadInfo(manifest().replace('"start":0', '"start":007'))
    expect(info.slots[0].start).toBe(7)
    expect(codes(issues)).toEqual(['manifest.non-standard-json'])
  })

  it('takes the first of duplicate keys', () => {
    const kit = (first: number) => JSON.stringify([first, ...Array(12).fill(KIT_EMPTY)])
    const { info, issues } = parseLoadInfo(
      `{"kit":${kit(258)},"kit":${kit(259)},` +
        `"slots":[{"slot":258,"slot":259,"file":"a.wav","file":"b.wav"}]}`,
    )
    expect(info.kit[0]).toBe(258)
    expect(info.slots).toEqual([expect.objectContaining({ slot: 258, file: 'a.wav' })])
    expect(issues.filter((issue) => issue.code === 'manifest.duplicate-key')).toEqual(
      ['kit', 'slots[0].slot', 'slots[0].file'].map((key) =>
        expect.objectContaining({ code: 'manifest.duplicate-key', data: { key } }),
      ),
    )
  })

  it('treats an empty file as clearing the slot', () => {
    const { info, issues } = parseLoadInfo(
      manifest({
        slots: [
          slotJson({ slot: 258, file: '' }),
          slotJson({ slot: 259 }),
          slotJson({ slot: 259, file: '' }),
        ],
      }),
    )
    expect(info.slots).toEqual([])
    expect(issues).toEqual([
      expect.objectContaining({ code: 'slot.file-empty', slot: 258, data: { index: 0 } }),
      expect.objectContaining({ code: 'slot.file-empty', slot: 259, data: { index: 2 } }),
      expect.objectContaining({ code: 'slot.duplicate', slot: 259, data: { index: 2 } }),
    ])
  })

  it('ends file at a NUL, as a C string does', () => {
    const { info } = parseLoadInfo(manifest({ slots: [slotJson({ file: 'a.wav\u0000junk' })] }))
    expect(info.slots[0].file).toBe('a.wav')
  })

  it('truncates numbers like cJSON valueint', () => {
    const { info } = parseLoadInfo(manifest({ slots: [slotJson({ start: 12.9 })] }))
    expect(info.slots[0].start).toBe(12)
  })

  it('reports every parse-time trigger of the broken card', () => {
    const card = brokenCard()
    const { issues } = parseLoadInfo(manifestOf(card))
    for (const code of [
      'kit.wrong-length',
      'kit.invalid-entry',
      'slot.out-of-range',
      'slot.duplicate',
      'slot.pitch-mode-unknown',
    ] as const) {
      const where = card.triggers[code]
      expect(issues).toContainEqual(
        expect.objectContaining(
          typeof where === 'number' ? { code, slot: where } : { code, path: where },
        ),
      )
    }
  })
})

describe('serialiseLoadInfo', () => {
  it('matches cJSON output for the empty manifest', () => {
    const info = emptyLoadInfo()
    expect(serialiseLoadInfo(info)).toBe(cjsonPrint(info))
    expect(serialiseLoadInfo(info)).toBe(
      '{\n\t"version":\t3,\n\t"trim_unit":\t"frames",\n\t"kit":\t[65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535],\n\t"slots":\t[]\n}',
    )
  })

  it('sorts slots and writes keys in firmware order', () => {
    const { info } = parseLoadInfo(manifestOf(typicalCard()))
    const shuffled = {
      ...info,
      slots: info.slots
        .toReversed()
        .map((slot) => Object.fromEntries(Object.entries(slot).toReversed()) as SlotRecord),
    }
    expect(serialiseLoadInfo(shuffled)).toBe(firmwareManifest(info))
  })

  it('escapes strings the way cJSON does', () => {
    const { info } = parseLoadInfo(manifest())
    info.slots[0].file = 'a"b\\c\td\u0001é.wav'
    expect(serialiseLoadInfo(info)).toBe(firmwareManifest(info))
  })
})
