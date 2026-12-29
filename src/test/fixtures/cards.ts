/**
 * Fixture SD cards, built in code. Each returns the files to put on a card, so unit tests can wrap
 * them in a `MemoryCardStore` and Playwright can write them into OPFS (`e2e/support/card.ts`).
 *
 * Firmware rules come from docs/reference/06-board-c-storage-sd-nvs.md ("ref 06").
 *
 * Imports are relative, not `@/`, because Playwright also loads this file.
 */
import {
  KIT_EMPTY,
  KIT_KEYS,
  LIMITS,
  MANIFEST_PATH,
  MANIFEST_TMP_PATH,
} from '../../lib/card/types.ts'
import type { IssueCode, LoadInfo, SlotRecord } from '../../lib/card/types.ts'
import { cjsonPrint } from './cjson.ts'
import { breakbeat, drum, type DrumVoice } from './drums.ts'
import { audioWav, makeWav, md7Wav } from './wav.ts'

export type CardFile = [path: string, data: Uint8Array | string]

export interface CardFixture {
  name: string
  files: CardFile[]
}

export interface BrokenCardFixture extends CardFixture {
  /** For each issue the card triggers, a path or slot number where it shows up. */
  triggers: Partial<Record<IssueCode, string | number>>
}

function slotRecord(
  slot: number,
  file: string,
  frames: number,
  extra: Partial<Omit<SlotRecord, 'slot' | 'file' | 'frames'>> = {},
): SlotRecord {
  const sampleRate = extra.sample_rate_hz ?? 48_000
  return {
    slot,
    file,
    start: 0,
    end: 0,
    sample_rate_hz: sampleRate,
    channels: 1,
    frames,
    duration_ms: Math.floor((frames * 1000) / sampleRate),
    pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
    ...extra,
  }
}

function kitOf(assigned: number[]): number[] {
  return Array.from({ length: KIT_KEYS }, (_, index) => assigned[index] ?? KIT_EMPTY)
}

/** Prints a manifest exactly as the firmware would write it. */
export function firmwareManifest(info: LoadInfo): string {
  return cjsonPrint({
    version: info.version,
    trim_unit: info.trim_unit,
    kit: info.kit,
    slots: info.slots.map((slot) => ({ ...slot, pitch: { ...slot.pitch } })),
  })
}

/** A blank card: no manifest, no files. */
export function emptyCard(): CardFixture {
  return { name: 'empty', files: [] }
}

/**
 * The example manifest from ref 06 §6, printed the way the firmware's cJSON writes it, with WAV
 * files that match its format fields. Note that the kit's third key points at slot 260, which has
 * no record: the firmware allows that.
 */
export function firmwareExampleCard(): CardFixture {
  const info: LoadInfo = {
    version: 3,
    trim_unit: 'frames',
    kit: kitOf([258, 259, 260]),
    slots: [
      slotRecord(258, 'kits/808/KICK_808.wav', 21_600),
      slotRecord(259, 'MIC_TAKE_03.WAV', 144_000, {
        start: 1200,
        end: 96_000,
        pitch: { mode: 'key-track', base_note: 62, fine_cents: -15 },
      }),
    ],
  }
  return {
    name: 'firmware-example',
    files: [
      [MANIFEST_PATH, firmwareManifest(info)],
      ['kits/808/KICK_808.wav', md7Wav(21_600)],
      ['MIC_TAKE_03.WAV', md7Wav(144_000)],
    ],
  }
}

/**
 * A realistic card: two kit folders, a stereo 44.1 kHz loop, a 7-key kit, trims and tuning. The
 * samples are synthesised drums (`drums.ts`), so the emulator's demo card sounds like a real kit.
 */
export function typicalCard(): CardFixture {
  return copyOf((typical ??= drumCard('typical')))
}

/**
 * `typicalCard()` with every sound cut to a few milliseconds: the same paths, slots, kit and tuning
 * in 20 KB rather than 1.2 MB. For tests that read a whole card through the fake MD-7, which sends
 * 384 bytes a message. Each file still takes several messages.
 */
export function shortCard(): CardFixture {
  return copyOf((short ??= drumCard('short', 600)))
}

// Synthesising the sounds takes about 200 ms of CPU and most tests that render the app want them, so
// each card is made once and handed out as copies, which a test can change.
let typical: CardFixture | undefined
let short: CardFixture | undefined

const copyOf = ({ name, files }: CardFixture): CardFixture => ({
  name,
  files: files.map(([path, data]) => [path, typeof data === 'string' ? data : data.slice()]),
})

/** The drum card, with sounds of at most `maxFrames`. */
function drumCard(name: string, maxFrames = Infinity): CardFixture {
  const drums: [string, DrumVoice][] = [
    ['KICK', 'kick'],
    ['SNARE', 'snare'],
    ['CLAP', 'clap'],
    ['CHH', 'closedHat'],
    ['OHH', 'openHat'],
  ]
  const percussion: [string, DrumVoice][] = [
    ['CONGA_HI', 'congaHigh'],
    ['CONGA_LO', 'congaLow'],
    ['SHAKER', 'shaker'],
  ]
  const files: CardFile[] = []
  const slots: SlotRecord[] = []
  let slot = 258

  for (const [folder, kit] of [
    ['808', drums],
    ['perc', percussion],
  ] as const) {
    for (const [file, voice] of kit) {
      const path = `kits/${folder}/${file}.wav`
      const samples = drum(voice).slice(0, maxFrames)
      files.push([path, audioWav([samples])])
      slots.push(slotRecord(slot++, path, samples.length))
    }
  }

  // Two bars at 96 BPM, trimmed in a little at each end.
  const loop = breakbeat(96, 44_100).map((channel) => channel.slice(0, maxFrames))
  const loopFrames = loop[0].length
  files.push(['loops/BREAK_96.wav', audioWav(loop, 44_100)])
  slots.push(
    slotRecord(slot++, 'loops/BREAK_96.wav', loopFrames, {
      sample_rate_hz: 44_100,
      channels: 2,
      start: Math.min(2205, loopFrames >> 3),
      end: loopFrames - Math.min(4410, loopFrames >> 3),
      duration_ms: Math.floor((loopFrames * 1000) / 44_100),
    }),
  )

  // Tune the conga down a fourth and slightly flat.
  slots[5] = { ...slots[5], pitch: { mode: 'original', base_note: 55, fine_cents: -12 } }
  // An unassigned file that isn't in any slot yet.
  files.push(['kits/perc/COWBELL.wav', audioWav([drum('cowbell').slice(0, maxFrames)])])

  const info: LoadInfo = {
    version: 3,
    trim_unit: 'frames',
    kit: kitOf([258, 259, 260, 261, 262, 263, 266]),
    slots,
  }
  return { name, files: [[MANIFEST_PATH, firmwareManifest(info)], ...files] }
}

/**
 * A card that breaks every validation rule in docs/v1-spec.md §4.2 except the manifest size limit
 * (see `oversizedManifestCard`). The manifest is written as raw text so it can contain things the
 * typed model can't, like duplicate slots.
 */
export function brokenCard(): BrokenCardFixture {
  const ok = md7Wav(4800)
  const longFolder = `samples/${'very_long_folder_name_'.repeat(4)}`
  const longPath = `${longFolder}/kick.wav`
  const crowded = Array.from(
    { length: 33 },
    (_, index) => `crowded/HIT_${String(index).padStart(2, '0')}.wav`,
  )

  const files: CardFile[] = [
    ['bad/EXTENSIBLE.wav', makeWav({ extensible: true })],
    ['bad/BITS24.wav', makeWav({ bitsPerSample: 24 })],
    ['bad/FLOAT32.wav', makeWav({ formatTag: 3, bitsPerSample: 32 })],
    ['bad/BITS8.wav', makeWav({ bitsPerSample: 8 })],
    ['bad/FMT_AFTER_DATA.wav', makeWav({ fmtAfterData: true })],
    ['bad/EMPTY_DATA.wav', makeWav({ emptyData: true })],
    ['bad/SIX_CHANNELS.wav', makeWav({ channels: 6 })],
    ['bad/NOT_A_WAV.wav', 'this is not a RIFF file'],
    ['names/DRUM_LOOP_FUNKY_GROOVE_01.wav', ok],
    ['names/DRUM_LOOP_FUNKY_GROOVE_02.wav', ok],
    ['names/CAFÉ_HIT.wav', ok],
    ['MIC_TAKE_01.WAV', ok],
    ['long/LONG_LOOP.wav', md7Wav(600_000)],
    [longPath, ok],
    ...crowded.map((path): CardFile => [path, ok]),
    [MANIFEST_TMP_PATH, '{"version":3'],
  ]

  const record = (slot: number, file: string, frames = 4800, extra: Partial<SlotRecord> = {}) =>
    slotRecord(slot, file, frames, extra)

  const manifest = cjsonPrint({
    version: 3,
    trim_unit: 'frames',
    kit: [
      258,
      'oops',
      300,
      999,
      259,
      KIT_EMPTY,
      KIT_EMPTY,
      KIT_EMPTY,
      KIT_EMPTY,
      KIT_EMPTY,
      KIT_EMPTY,
      KIT_EMPTY,
    ],
    slots: [
      { ...record(258, 'bad/EXTENSIBLE.wav', 480) },
      { ...record(259, 'missing/GONE.wav') },
      { ...record(260, 'names/DRUM_LOOP_FUNKY_GROOVE_01.wav', 4800, { start: 4000, end: 1000 }) },
      { ...record(261, 'names/DRUM_LOOP_FUNKY_GROOVE_02.wav', 4800, { end: 9000 }) },
      { ...record(262, 'names/CAFÉ_HIT.wav', 4800, { sample_rate_hz: 44_100 }) },
      { ...record(263, 'MIC_TAKE_01.WAV', 0, { sample_rate_hz: 0, duration_ms: 0 }) },
      { ...record(264, 'long/LONG_LOOP.wav', 600_000) },
      { ...record(265, longPath) },
      { ...record(265, 'names/DRUM_LOOP_FUNKY_GROOVE_01.wav') },
      { ...record(400, 'names/DRUM_LOOP_FUNKY_GROOVE_01.wav') },
      {
        ...record(266, 'names/DRUM_LOOP_FUNKY_GROOVE_02.wav', 4800, {
          pitch: { mode: 'bend' as never, base_note: 60, fine_cents: 0 },
        }),
      },
    ],
  })

  return {
    name: 'broken',
    files: [[MANIFEST_PATH, manifest], ...files],
    triggers: {
      'manifest.tmp-present': MANIFEST_TMP_PATH,
      'kit.wrong-length': MANIFEST_PATH,
      'kit.invalid-entry': MANIFEST_PATH,
      'kit.unknown-slot': MANIFEST_PATH,
      'slot.out-of-range': 400,
      'slot.duplicate': 265,
      'slot.file-missing': 259,
      'slot.format-mismatch': 262,
      'slot.format-missing': 263,
      'slot.pitch-mode-unknown': 266,
      'slot.too-long-for-patch-sampler': 264,
      'trim.start-after-end': 260,
      'trim.end-past-frames': 261,
      'path.too-long': longPath,
      'name.non-ascii': 'names/CAFÉ_HIT.wav',
      'name.prefix-clash': 'names/DRUM_LOOP_FUNKY_GROOVE_01.wav',
      'folder.over-limit': 'crowded',
      'wav.extensible': 'bad/EXTENSIBLE.wav',
      'wav.not-16-bit': 'bad/BITS24.wav',
      'wav.not-pcm': 'bad/FLOAT32.wav',
      'wav.fmt-after-data': 'bad/FMT_AFTER_DATA.wav',
      'wav.no-data': 'bad/EMPTY_DATA.wav',
      'wav.channels': 'bad/SIX_CHANNELS.wav',
      'wav.unreadable': 'bad/NOT_A_WAV.wav',
      'mic-take.may-be-corrupt': 'MIC_TAKE_01.WAV',
    },
  }
}

/** Frames between clicks on the ruler WAV: 100 ms at 48 kHz. */
export const RULER_STEP = 4800
const RULER_CLICKS = 20
/** A frame count either side of the patch sampler's limit (ref 06 §4). */
const PATCH_LIMIT_MARGIN = 4800

/** A 1 ms burst of 1 kHz at `RULER_STEP` intervals, every fifth one louder, so trims can be counted. */
function clickRuler(): Float32Array {
  const samples = new Float32Array(RULER_STEP * RULER_CLICKS)
  for (let click = 0; click < RULER_CLICKS; click++) {
    const level = click % 5 === 0 ? 0.9 : 0.4
    for (let frame = 0; frame < 48; frame++) {
      samples[click * RULER_STEP + frame] = level * Math.sin((2 * Math.PI * 1000 * frame) / 48_000)
    }
  }
  return samples
}

function sine(frequency: number, frames: number, sampleRate: number): Float32Array {
  return Float32Array.from(
    { length: frames },
    (_, frame) => 0.5 * Math.sin((2 * Math.PI * frequency * frame) / sampleRate),
  )
}

/**
 * Signals for the hardware pass (docs/plan/hardware-pass.md §3, S2), so trim, pitch, listing
 * order and the patch-sampler limit can be measured rather than judged by ear. Kit keys from C4:
 *
 * | Key | Slot | File                          | Set up                    | Expect                 |
 * | --- | ---- | ----------------------------- | ------------------------- | ---------------------- |
 * | C4  | 258  | `tones/SINE48_BASE60.wav`     | 1 kHz, 48 kHz, base 60    | 1 kHz                  |
 * | C#4 | 259  | `tones/SINE48_BASE72.wav`     | base 72                   | 2 kHz (a transpose)    |
 * | D4  | 260  | `tones/SINE48_BASE48.wav`     | base 48                   | 500 Hz                 |
 * | D#4 | 261  | `tones/SINE48_FINE50.wav`     | fine +50 cents            | about 1 029 Hz         |
 * | E4  | 262  | `tones/SINE44_BASE60.wav`     | 1 kHz, 44.1 kHz, base 60  | 1 kHz, like C4         |
 * | F4  | 263  | `ruler/RULER_FULL.wav`        | 20 clicks, no trim        | 20 clicks              |
 * | F#4 | 264  | `ruler/RULER_TRIM_3_TO_8.wav` | start 9 600, end 38 400   | clicks 3–8 (6 clicks)  |
 * | G4  | 265  | `ruler/RULER_FROM_2.wav`      | start 4 800, end 0        | clicks 2–20            |
 * | G#4 | 266  | `stereo/STEREO_L440_R880.wav` | 440 Hz left, 880 Hz right | stereo                 |
 * | A4  | 267  | `limit/PATCH_UNDER.wav`       | just under 524 288 frames | arms as a patch        |
 * | A#4 | 268  | `limit/PATCH_OVER.wav`        | just over                 | refused or cut         |
 *
 * `listing/` holds 40 short files, `F01.wav` to `F40.wav`, written in that order and in no slot,
 * to see which 32 the device lists.
 */
export function testSignalCard(): CardFixture {
  const files: CardFile[] = []
  const slots: SlotRecord[] = []
  const add = (
    file: string,
    samples: Float32Array[],
    sampleRate = 48_000,
    extra: Partial<Omit<SlotRecord, 'slot' | 'file' | 'frames'>> = {},
  ) => {
    files.push([file, audioWav(samples, sampleRate)])
    slots.push(
      slotRecord(258 + slots.length, file, samples[0].length, {
        sample_rate_hz: sampleRate,
        channels: samples.length,
        ...extra,
      }),
    )
  }
  const pitch = (base_note: number, fine_cents = 0) => ({
    pitch: { mode: 'original' as const, base_note, fine_cents },
  })

  const tone = sine(1000, 96_000, 48_000)
  add('tones/SINE48_BASE60.wav', [tone])
  add('tones/SINE48_BASE72.wav', [tone], 48_000, pitch(72))
  add('tones/SINE48_BASE48.wav', [tone], 48_000, pitch(48))
  add('tones/SINE48_FINE50.wav', [tone], 48_000, pitch(60, 50))
  add('tones/SINE44_BASE60.wav', [sine(1000, 88_200, 44_100)], 44_100)

  const ruler = clickRuler()
  add('ruler/RULER_FULL.wav', [ruler])
  add('ruler/RULER_TRIM_3_TO_8.wav', [ruler], 48_000, {
    start: 2 * RULER_STEP,
    end: 8 * RULER_STEP,
  })
  add('ruler/RULER_FROM_2.wav', [ruler], 48_000, { start: RULER_STEP, end: 0 })

  add('stereo/STEREO_L440_R880.wav', [sine(440, 96_000, 48_000), sine(880, 96_000, 48_000)])

  const limit = LIMITS.patchSamplerMaxFrames
  add('limit/PATCH_UNDER.wav', [sine(1000, limit - PATCH_LIMIT_MARGIN, 48_000)])
  add('limit/PATCH_OVER.wav', [sine(1000, limit + PATCH_LIMIT_MARGIN, 48_000)])

  const blip = md7Wav(480)
  for (let index = 1; index <= 40; index++) {
    files.push([`listing/F${String(index).padStart(2, '0')}.wav`, blip])
  }

  const info: LoadInfo = {
    version: 3,
    trim_unit: 'frames',
    kit: kitOf(slots.map(({ slot }) => slot)),
    slots,
  }
  return { name: 'test-signals', files: [[MANIFEST_PATH, firmwareManifest(info)], ...files] }
}

/** A manifest over the 64 KB limit: the device ignores it and boots with no slots (ref 06 §6). */
export function oversizedManifestCard(): CardFixture {
  const padding = 'x'.repeat(70_000)
  const info: LoadInfo = {
    version: 3,
    trim_unit: 'frames',
    kit: kitOf([258]),
    slots: [slotRecord(258, `kick.wav`, 4800)],
  }
  const manifest = firmwareManifest(info).replace('"frames"', `"frames${padding}"`)
  return {
    name: 'oversized-manifest',
    files: [
      [MANIFEST_PATH, manifest],
      ['kick.wav', md7Wav(4800)],
    ],
  }
}
