/**
 * Extra cards for the conformance suite: manifests that probe where cJSON and the firmware's
 * restore path could disagree with `parseLoadInfo`. They stay inside the range where the firmware's
 * double-to-integer casts are defined C, so the results don't depend on the host CPU. (Negative or
 * oversized numbers are undefined behaviour in `load_info.c` and are left out on purpose.)
 */
import type { CardFixture } from '@/test/fixtures/cards'
import { MANIFEST_PATH } from '@/lib/card/types'

const KIT_EMPTY13 = Array.from({ length: 13 }, () => 65535)

function slot(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    slot: 258,
    file: 'kick.wav',
    start: 0,
    end: 0,
    sample_rate_hz: 48000,
    channels: 1,
    frames: 4800,
    duration_ms: 100,
    pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
    ...fields,
  }
}

function card(name: string, text: string | Uint8Array): CardFixture {
  return { name, files: [[MANIFEST_PATH, text]] }
}

function manifestText(fields: Record<string, unknown>): string {
  return JSON.stringify({ version: 3, trim_unit: 'frames', kit: KIT_EMPTY13, slots: [], ...fields })
}

export function edgeCaseCards(): CardFixture[] {
  // 119 ASCII bytes then "é" (2 bytes): byte 120 falls in the middle of the character.
  const splitName = `${'a'.repeat(119)}é.wav`

  return [
    card('empty-manifest', ''),
    card('not-an-object', '[1, 2, 3]'),
    card('truncated-json', '{"version":3,"kit":[258'),
    card(
      'trailing-text',
      `${manifestText({ kit: [258, ...KIT_EMPTY13.slice(1)], slots: [slot({})] })}\n// saved by hand`,
    ),
    card(
      'duplicate-keys',
      `{"kit":[258,65535,65535,65535,65535,65535,65535,65535,65535,65535,65535,65535,65535],` +
        `"kit":[259,65535,65535,65535,65535,65535,65535,65535,65535,65535,65535,65535,65535],` +
        `"slots":[{"slot":258,"slot":259,"file":"a.wav","file":"b.wav"}]}`,
    ),
    card(
      'utf8-bom',
      new Uint8Array([
        0xef,
        0xbb,
        0xbf,
        ...new TextEncoder().encode(manifestText({ slots: [slot({})] })),
      ]),
    ),
    card('file-split-utf8', manifestText({ slots: [slot({ file: splitName })] })),
    card('file-control-chars', manifestText({ slots: [slot({ file: 'tab\there\u0001.wav' })] })),
    card('file-unicode', manifestText({ slots: [slot({ file: 'kits/café/ドラム.wav' })] })),
    card(
      'empty-file-field',
      manifestText({
        slots: [slot({ slot: 258, file: '' }), slot({ slot: 259 }), slot({ slot: 259, file: '' })],
      }),
    ),
    card(
      'fractional-numbers',
      manifestText({
        kit: [258.9, 259.2, ...KIT_EMPTY13.slice(2)],
        slots: [
          slot({ slot: 258.9, start: 10.7, end: 2e3, channels: 1.5, frames: 4800.99 }),
          slot({ slot: 259.2, pitch: { mode: 'original', base_note: 59.9, fine_cents: -7.5 } }),
        ],
      }),
    ),
    card(
      'wrong-types',
      manifestText({
        kit: ['258', null, true, { slot: 258 }, 258, 259],
        slots: [
          slot({ slot: '260' }),
          slot({ slot: 261, file: 42 }),
          slot({ slot: 262, start: '5', channels: null, pitch: 'key-track' }),
          slot({ slot: 263, pitch: { mode: 1, base_note: '62', fine_cents: [] } }),
          'not a record',
        ],
      }),
    ),
    card('kit-too-long', manifestText({ kit: [...KIT_EMPTY13, 258, 259], slots: [slot({})] })),
    card('kit-not-array', manifestText({ kit: { 0: 258 }, slots: [slot({})] })),
    card('slots-not-array', manifestText({ slots: { 0: slot({}) } })),
    card(
      'slot-range-edges',
      manifestText({
        kit: [257, 258, 359, 360, 0, 65535, 65534, ...KIT_EMPTY13.slice(7)],
        slots: [257, 258, 359, 360].map((n) => slot({ slot: n })),
      }),
    ),
  ]
}
