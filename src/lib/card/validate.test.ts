import { describe, expect, it } from 'vitest'

import type { CardEntry } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { emptyLoadInfo, parseLoadInfo } from '@/lib/card/parse'
import {
  KIT_EMPTY,
  LIMITS,
  MANIFEST_PATH,
  MANIFEST_TMP_PATH,
  type Issue,
  type IssueCode,
  type LoadInfo,
  type SlotRecord,
} from '@/lib/card/types'
import { validate, visibleEntries } from '@/lib/card/validate'
import type { WavInfo } from '@/lib/wav/types'
import {
  brokenCard,
  emptyCard,
  firmwareExampleCard,
  typicalCard,
  type CardFixture,
} from '@/test/fixtures/cards'

/** A WAV header as WP3's parser would report it; defaults to the canonical MD-7 form. */
const wavInfo = (extra: Partial<WavInfo> = {}): WavInfo => {
  const info: WavInfo = {
    formatTag: 1,
    extensible: false,
    bitsPerSample: 16,
    channels: 1,
    sampleRate: 48_000,
    frames: 4800,
    dataOffset: 44,
    dataBytes: 0,
    fmtBeforeData: true,
    ...extra,
  }
  return {
    ...info,
    dataBytes: extra.dataBytes ?? (info.frames * info.channels * info.bitsPerSample) / 8,
  }
}

async function open(card: CardFixture) {
  const entries: CardEntry[] = []
  for await (const entry of new MemoryCardStore(card.files).walk()) entries.push(entry)
  const text = card.files.find(([path]) => path === MANIFEST_PATH)?.[1]
  const parsed = typeof text === 'string' ? parseLoadInfo(text) : undefined
  return { entries, info: parsed?.info ?? emptyLoadInfo(), parseIssues: parsed?.issues ?? [] }
}

/** Headers for a clean card's WAVs, read off its (correct) manifest. */
const wavsFor = (info: LoadInfo, extra: [string, WavInfo][] = []) =>
  new Map<string, WavInfo | null>([
    ...info.slots.map((slot): [string, WavInfo] => [
      slot.file,
      wavInfo({ sampleRate: slot.sample_rate_hz, channels: slot.channels, frames: slot.frames }),
    ]),
    ...extra,
  ])

/** What WP3 would report for every WAV on `brokenCard()`. */
const brokenWavs = new Map<string, WavInfo | null>([
  ['bad/EXTENSIBLE.wav', wavInfo({ extensible: true, frames: 480 })],
  ['bad/BITS24.wav', wavInfo({ bitsPerSample: 24, frames: 480 })],
  ['bad/FLOAT32.wav', wavInfo({ formatTag: 3, bitsPerSample: 32, frames: 480 })],
  ['bad/BITS8.wav', wavInfo({ bitsPerSample: 8, frames: 480 })],
  ['bad/FMT_AFTER_DATA.wav', wavInfo({ fmtBeforeData: false, frames: 480 })],
  ['bad/EMPTY_DATA.wav', wavInfo({ frames: 0 })],
  ['bad/SIX_CHANNELS.wav', wavInfo({ channels: 6, frames: 480 })],
  ['bad/NOT_A_WAV.wav', null],
  ['names/DRUM_LOOP_FUNKY_GROOVE_01.wav', wavInfo()],
  ['names/DRUM_LOOP_FUNKY_GROOVE_02.wav', wavInfo()],
  ['names/CAFÉ_HIT.wav', wavInfo()],
  ['MIC_TAKE_01.WAV', wavInfo()],
  ['long/LONG_LOOP.wav', wavInfo({ frames: 600_000 })],
])

const record = (extra: Partial<SlotRecord> = {}): SlotRecord => ({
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

const manifestWith = (...slots: SlotRecord[]): LoadInfo => ({ ...emptyLoadInfo(), slots })

const file = (path: string): CardEntry => ({ path, kind: 'file', size: 1 })
const dir = (path: string): CardEntry => ({ path, kind: 'dir' })

/** Runs `validate` on a one-slot card with `kick.wav` present. */
const check = (
  slot: SlotRecord = record(),
  header: WavInfo | null = wavInfo(),
  entries: CardEntry[] = [file(slot.file)],
) => validate(manifestWith(slot), entries, new Map([[slot.file, header]]))

const codes = (issues: Issue[]) => issues.map((issue) => issue.code)

describe('validate on the fixture cards', () => {
  it('finds nothing wrong with an empty card', async () => {
    const { entries, info } = await open(emptyCard())
    expect(validate(info, entries, new Map())).toEqual([])
  })

  it('only flags the mic take and the empty kit key on the firmware example', async () => {
    const { entries, info } = await open(firmwareExampleCard())
    expect(validate(info, entries, wavsFor(info))).toEqual([
      {
        code: 'kit.unknown-slot',
        severity: 'warning',
        path: MANIFEST_PATH,
        slot: 260,
        data: { key: 2 },
      },
      { code: 'mic-take.may-be-corrupt', severity: 'info', path: 'MIC_TAKE_03.WAV' },
    ])
  })

  it('finds nothing wrong with the typical card', async () => {
    const { entries, info } = await open(typicalCard())
    const cowbell = wavInfo({ frames: 12_000 })
    expect(validate(info, entries, wavsFor(info, [['kits/perc/COWBELL.wav', cowbell]]))).toEqual([])
  })

  describe('broken card', async () => {
    const card = brokenCard()
    const { entries, info, parseIssues } = await open(card)
    const issues = [...parseIssues, ...validate(info, entries, brokenWavs)]

    it.each(Object.entries(card.triggers) as [IssueCode, string | number][])(
      'reports %s at %j',
      (code, where) => {
        const match = typeof where === 'number' ? { code, slot: where } : { code, path: where }
        expect(issues).toContainEqual(expect.objectContaining(match))
      },
    )

    it('reports every issue code it should and no others', () => {
      const expected = new Set([
        ...Object.keys(card.triggers),
        // Rules that brokenCard() has no trigger entry for.
        'wav.not-16-bit',
      ])
      expect(new Set(codes(issues))).toEqual(expected)
    })
  })
})

describe('manifest rules', () => {
  it('flags a manifest that would be too large', () => {
    const issues = validate(emptyLoadInfo(), [], new Map(), LIMITS.manifestMaxBytes + 1)
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'manifest.too-large',
        severity: 'error',
        data: { limit: LIMITS.manifestMaxBytes, actual: LIMITS.manifestMaxBytes + 1 },
      }),
    ])
    expect(validate(emptyLoadInfo(), [], new Map(), LIMITS.manifestMaxBytes)).toEqual([])
  })

  it('flags a stale temp manifest', () => {
    expect(codes(validate(emptyLoadInfo(), [file(MANIFEST_TMP_PATH)], new Map()))).toEqual([
      'manifest.tmp-present',
    ])
    expect(validate(emptyLoadInfo(), [file(MANIFEST_PATH)], new Map())).toEqual([])
  })
})

describe('kit rules', () => {
  it('flags keys pointing at empty slots', () => {
    const info = { ...manifestWith(record()), kit: [258, 300, ...Array(11).fill(KIT_EMPTY)] }
    const issues = validate(info, [file('kick.wav')], new Map([['kick.wav', wavInfo()]]))
    expect(issues).toEqual([expect.objectContaining({ code: 'kit.unknown-slot', slot: 300 })])
  })

  it('flags a kit of the wrong length', () => {
    const info = { ...emptyLoadInfo(), kit: [KIT_EMPTY] }
    expect(codes(validate(info, [], new Map()))).toEqual(['kit.wrong-length'])
  })
})

describe('slot rules', () => {
  it('accepts a correct slot', () => {
    expect(check()).toEqual([])
  })

  it('flags a missing file', () => {
    expect(check(record(), wavInfo(), [])).toEqual([
      { code: 'slot.file-missing', severity: 'error', slot: 258, path: 'kick.wav' },
    ])
  })

  it('matches file names case-insensitively, like FAT', () => {
    const issues = validate(
      manifestWith(record({ file: 'KICK.WAV' })),
      [file('kick.wav')],
      new Map([['kick.wav', wavInfo({ sampleRate: 44_100 })]]),
    )
    expect(codes(issues)).toEqual(['slot.format-mismatch'])
  })

  it.each([
    ['/kick.wav', 'path.invalid'],
    ['a/../kick.wav', 'path.invalid'],
    ['c:kick.wav', 'path.invalid'],
    [`${'a'.repeat(92)}.wav`, 'path.too-long'],
  ])('flags the slot path %j', (path, code) => {
    expect(codes(check(record({ file: path }), wavInfo(), [file(path)]))).toContain(code)
  })

  it('accepts a 95-character path', () => {
    const path = `${'a'.repeat(91)}.wav`
    expect(check(record({ file: path }), wavInfo(), [file(path)])).toEqual([])
  })

  it('flags zero format fields', () => {
    const issues = check(record({ sample_rate_hz: 0, frames: 0 }))
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'slot.format-missing',
        slot: 258,
        data: { fields: 'sample_rate_hz,frames' },
      }),
    ])
  })

  it('flags each format field that does not match the file', () => {
    const issues = check(record({ sample_rate_hz: 44_100, channels: 2 }))
    expect(issues.map((issue) => issue.data)).toEqual([
      { field: 'sample_rate_hz', expected: 48_000, actual: 44_100 },
      { field: 'channels', expected: 1, actual: 2 },
    ])
    expect(new Set(codes(issues))).toEqual(new Set(['slot.format-mismatch']))
  })

  it('does not compare formats with an unreadable file', () => {
    expect(codes(check(record({ sample_rate_hz: 44_100 }), null))).toEqual(['wav.unreadable'])
  })

  it.each([
    [100, 4800, []],
    [0, 4800, []],
    [100, 0, []],
    [100, 100, ['trim.start-after-end']],
    [200, 100, ['trim.start-after-end']],
    [0, 4801, ['trim.end-past-frames']],
  ])('checks trim start %d, end %d', (start, end, expected) => {
    expect(codes(check(record({ start, end })))).toEqual(expected)
  })

  it('flags samples too long for the patch sampler after trim', () => {
    const frames = LIMITS.patchSamplerMaxFrames + 100
    const long = (extra: Partial<SlotRecord>) =>
      codes(check(record({ frames, ...extra }), wavInfo({ frames })))
    expect(long({})).toEqual(['slot.too-long-for-patch-sampler'])
    expect(long({ start: 100 })).toEqual([])
    expect(long({ end: LIMITS.patchSamplerMaxFrames })).toEqual([])
    expect(long({ start: 50, end: LIMITS.patchSamplerMaxFrames + 51 })).toEqual([
      'slot.too-long-for-patch-sampler',
    ])
  })
})

describe('C type ranges', () => {
  it.each<[Partial<SlotRecord>, string, number]>([
    [{ start: -1 }, 'start', -1],
    [{ end: 2 ** 32 }, 'end', 2 ** 32],
    [{ channels: 256 }, 'channels', 256],
    [{ pitch: { mode: 'original', base_note: 40_000, fine_cents: 0 } }, 'base_note', 40_000],
    [{ pitch: { mode: 'original', base_note: 60, fine_cents: -32_769 } }, 'fine_cents', -32_769],
  ])('flags %j', (extra, field, value) => {
    const issues = check(record(extra), wavInfo()).filter(
      (issue) => issue.code === 'slot.value-out-of-range',
    )
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        slot: 258,
        data: expect.objectContaining({ field, value }),
      }),
    ])
  })

  it('accepts the edges of each type', () => {
    const edges = record({
      start: 0,
      end: 2 ** 32 - 1,
      pitch: { mode: 'original', base_note: -32_768, fine_cents: 32_767 },
    })
    expect(codes(check(edges, wavInfo()))).not.toContain('slot.value-out-of-range')
  })
})

describe('WAV rules', () => {
  it.each<[Partial<WavInfo>, IssueCode[]]>([
    [{ extensible: true }, ['wav.extensible']],
    [
      { extensible: true, formatTag: 3, bitsPerSample: 32 },
      ['wav.extensible', 'wav.not-pcm', 'wav.not-16-bit'],
    ],
    [{ formatTag: 3, bitsPerSample: 32 }, ['wav.not-pcm', 'wav.not-16-bit']],
    [{ bitsPerSample: 24 }, ['wav.not-16-bit']],
    [{ bitsPerSample: 8 }, ['wav.not-16-bit']],
    [{ channels: 6 }, ['wav.channels']],
    [{ channels: 0, dataBytes: 9600 }, ['wav.channels']],
    [{ channels: 2 }, []],
    [{ fmtBeforeData: false }, ['wav.fmt-after-data']],
    [{ frames: 0, dataBytes: 0 }, ['wav.no-data']],
    [{ sampleRate: 22_050 }, []],
    [{ sampleRate: 0 }, ['wav.unreadable']],
  ])('checks %j', (header, expected) => {
    const issues = validate(emptyLoadInfo(), [file('a.wav')], new Map([['a.wav', wavInfo(header)]]))
    expect(codes(issues)).toEqual(expected)
    expect(issues.every((issue) => issue.severity === 'error' && issue.path === 'a.wav')).toBe(true)
  })

  it('flags unreadable files', () => {
    expect(validate(emptyLoadInfo(), [file('a.wav')], new Map([['a.wav', null]]))).toEqual([
      { code: 'wav.unreadable', severity: 'error', path: 'a.wav' },
    ])
  })
})

describe('listing rules', () => {
  const run = (entries: CardEntry[]) => validate(emptyLoadInfo(), entries, new Map())

  it('flags a folder with more than 32 visible entries', () => {
    const many = (count: number) => [
      dir('d'),
      ...Array.from({ length: count }, (_, i) => file(`d/S${i}.wav`)),
    ]
    expect(run(many(32))).toEqual([])
    expect(run(many(33))).toEqual([
      expect.objectContaining({
        code: 'folder.over-limit',
        path: 'd',
        data: { limit: 32, actual: 33 },
      }),
    ])
    // Hidden entries don't count.
    expect(run([...many(32), file('d/.DS_Store'), file('d/readme.txt')])).toEqual([])
  })

  it('counts the card root as a folder', () => {
    const entries = Array.from({ length: 33 }, (_, i) => file(`S${i}.wav`))
    expect(run(entries)).toEqual([expect.objectContaining({ code: 'folder.over-limit', path: '' })])
  })

  it('flags names in a folder that share their first 20 characters', () => {
    const issues = run([file('ABCDEFGHIJKLMNOPQRST_1.wav'), file('ABCDEFGHIJKLMNOPQRST_2.wav')])
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'name.prefix-clash',
        path: 'ABCDEFGHIJKLMNOPQRST_1.wav',
        data: { prefix: 'ABCDEFGHIJKLMNOPQRST', other: 'ABCDEFGHIJKLMNOPQRST_2.wav' },
      }),
      expect.objectContaining({ code: 'name.prefix-clash', path: 'ABCDEFGHIJKLMNOPQRST_2.wav' }),
    ])
    expect(run([file('ABCDEFGHIJKLMNOPQR_1.wav'), file('ABCDEFGHIJKLMNOPQR_2.wav')])).toEqual([])
    expect(
      run([file('a/ABCDEFGHIJKLMNOPQRST_1.wav'), file('b/ABCDEFGHIJKLMNOPQRST_2.wav')]),
    ).toEqual([])
  })

  it.each([
    ['CAFÉ.wav', 'É'],
    ['kick#1.wav', '#'],
    ["it's.wav", "'"],
    ['ü', 'ü'],
  ])('flags the name %j', (name, char) => {
    const entry = name.endsWith('.wav') ? file(name) : dir(name)
    expect(run([entry])).toEqual([
      { code: 'name.non-ascii', severity: 'warning', path: name, data: { char } },
    ])
  })

  it('accepts plain names', () => {
    expect(run([dir('My Kit (2)'), file('My Kit (2)/kick-01_a+b.wav')])).toEqual([])
  })

  it('flags card paths that are too long', () => {
    const path = `${'a'.repeat(92)}.wav`
    expect(run([file(path)])).toEqual([
      expect.objectContaining({ code: 'path.too-long', path, data: { limit: 95, actual: 96 } }),
    ])
  })

  it('reports a slot file path once, with the slot', () => {
    const path = `${'a'.repeat(92)}.wav`
    const issues = check(record({ file: path }), wavInfo(), [file(path)])
    expect(issues).toEqual([expect.objectContaining({ code: 'path.too-long', slot: 258 })])
  })

  it('flags mic takes', () => {
    expect(run([file('MIC_TAKE_07.WAV')])).toEqual([
      { code: 'mic-take.may-be-corrupt', severity: 'info', path: 'MIC_TAKE_07.WAV' },
    ])
    expect(run([file('MIC_TAKES.WAV'), file('MY_MIC_TAKE_01.WAV')])).toEqual([])
  })
})

describe('visibleEntries', () => {
  it('keeps folders, .wav and .sf2 files and hides everything else', () => {
    const entries = [
      dir('kits'),
      file('kits/kick.wav'),
      file('kits/KICK.WAV'),
      file('piano.SF2'),
      file('notes.txt'),
      file(MANIFEST_PATH),
      file('kits/._kick.wav'),
      dir('.Trashes'),
      file('.Trashes/old.wav'),
      dir('.hidden'),
      dir('.hidden/inner'),
      file('.hidden/inner/a.wav'),
      file(`${'n'.repeat(117)}.wav`),
      file(`${'n'.repeat(116)}.wav`),
    ]
    expect(visibleEntries(entries).map((entry) => entry.path)).toEqual([
      'kits',
      'kits/kick.wav',
      'kits/KICK.WAV',
      'piano.SF2',
      `${'n'.repeat(116)}.wav`,
    ])
  })
})
