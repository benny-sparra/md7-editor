import i18n from 'i18next'
import { describe, expect, it } from 'vitest'

import { parseLoadInfo } from '@/lib/card/parse'
import type { CardStoreErrorCode } from '@/lib/card/card-store'
import type { Issue, IssueCode } from '@/lib/card/types'
import type { DeviceErrorCode } from '@/lib/device/errors'
import type { MidiAccessErrorCode } from '@/lib/midi/midi-access'
import { EFFECTS_PARAMS, SETTINGS_PARAMS, SOUND_PARAMS } from '@/lib/params/definitions'
import type { ParamUnit } from '@/lib/params/types'
import { PATCH_BANK_LABEL_KEYS } from '@/lib/patches/search'
import type { WorkspaceErrorCode } from '@/lib/workspace/errors'
import { brokenCard } from '@/test/fixtures/cards'
import { errorMessage, issueMessage, kitKeyName, noteName, paramValue, tKey } from './messages'

/**
 * Every issue code, as a record so the compiler fails here when `IssueCode` gains a code; the
 * test then fails until the code has a message.
 */
const ISSUE_CODES: Record<IssueCode, true> = {
  'manifest.invalid-json': true,
  'manifest.too-large': true,
  'manifest.tmp-present': true,
  'manifest.field-defaulted': true,
  'manifest.trailing-text': true,
  'manifest.duplicate-key': true,
  'manifest.non-standard-json': true,
  'slot.out-of-range': true,
  'slot.duplicate': true,
  'slot.invalid-record': true,
  'slot.file-missing': true,
  'slot.file-truncated': true,
  'slot.file-empty': true,
  'slot.value-out-of-range': true,
  'slot.format-missing': true,
  'slot.format-mismatch': true,
  'slot.pitch-mode-unknown': true,
  'slot.too-long-for-patch-sampler': true,
  'kit.wrong-length': true,
  'kit.invalid-entry': true,
  'kit.unknown-slot': true,
  'path.invalid': true,
  'path.too-long': true,
  'name.non-ascii': true,
  'name.prefix-clash': true,
  'folder.over-limit': true,
  'wav.unreadable': true,
  'wav.not-pcm': true,
  'wav.extensible': true,
  'wav.not-16-bit': true,
  'wav.channels': true,
  'wav.fmt-after-data': true,
  'wav.no-data': true,
  'trim.start-after-end': true,
  'trim.end-past-frames': true,
  'mic-take.may-be-corrupt': true,
}

const CARD_ERRORS: Record<CardStoreErrorCode, true> = {
  'not-found': true,
  'not-allowed': true,
  'read-only': true,
  quota: true,
  'invalid-path': true,
  'not-a-file': true,
  'not-a-folder': true,
  unknown: true,
}
const WORKSPACE_ERRORS: Record<WorkspaceErrorCode, true> = {
  'not-found': true,
  quota: true,
  unavailable: true,
  conflict: true,
  outdated: true,
  unknown: true,
}
const MIDI_ERRORS: Record<MidiAccessErrorCode, true> = {
  unsupported: true,
  'permission-denied': true,
  'insecure-context': true,
}
const DEVICE_ERRORS: DeviceErrorCode[] = [
  ...Object.keys(CARD_ERRORS).map((code) => `card.${code}` as DeviceErrorCode),
  ...Object.keys(WORKSPACE_ERRORS).map((code) => `workspace.${code}` as DeviceErrorCode),
  ...Object.keys(MIDI_ERRORS).map((code) => `midi.${code}` as DeviceErrorCode),
  'convert.no-web-audio',
  'convert.decode-failed',
  'convert.empty',
  'wav.unreadable',
  'audio.unavailable',
  'audio.decode-failed',
  'unknown',
]

const UNITS: Record<ParamUnit, true> = {
  hz: true,
  ms: true,
  seconds: true,
  q: true,
  octaves: true,
  percent: true,
  midiChannel: true,
  bpm: true,
}

const t = i18n.t.bind(i18n)
const has = (key: string) => i18n.exists(key) && typeof i18n.t(key as never) === 'string'

describe('messages', () => {
  it('has a message for every IssueCode', () => {
    const missing = Object.keys(ISSUE_CODES).filter((code) => !has(`issues.${code}`))
    expect(missing).toEqual([])
  })

  it('fills in every value an issue carries', () => {
    const { issues } = parseLoadInfo(String(brokenCard().files[0][1]))
    const samples: Issue[] = [
      ...issues,
      { code: 'manifest.too-large', severity: 'error', data: { limit: 65_536, actual: 70_000 } },
      { code: 'path.too-long', severity: 'error', path: 'x', data: { limit: 95, actual: 112 } },
      { code: 'wav.not-16-bit', severity: 'error', path: 'x', data: { actual: 24 } },
      { code: 'kit.unknown-slot', severity: 'warning', slot: 300, data: { key: 2 } },
      { code: 'name.prefix-clash', severity: 'warning', data: { prefix: 'ABC', other: 'b.wav' } },
      {
        code: 'slot.format-mismatch',
        severity: 'error',
        slot: 262,
        data: { field: 'sample_rate_hz', expected: 48_000, actual: 44_100 },
      },
      {
        code: 'slot.value-out-of-range',
        severity: 'error',
        slot: 262,
        data: { field: 'base_note', value: 99_999, min: -32_768, max: 32_767 },
      },
    ]
    for (const issue of samples) {
      const text = issueMessage(t, issue)
      expect(`${issue.code}: ${text}`).not.toMatch(/{{|undefined|: issues\./)
    }
    expect(issueMessage(t, samples.at(-2)!)).toContain('sample rate')
    expect(
      issueMessage(
        t,
        samples.find((i) => i.code === 'kit.unknown-slot')!,
      ),
    ).toContain('D4')
  })

  it('has a message for every device error code', () => {
    const missing = DEVICE_ERRORS.filter((code) => !has(`errors.${code}`))
    expect(missing).toEqual([])
    expect(errorMessage(t, 'midi.permission-denied')).toMatch(/permission/i)
  })

  it('has a message for every edit issue code', () => {
    const codes = ['edit.range-empty', 'edit.range-outside', 'edit.value-invalid', 'edit.empty']
    expect(codes.filter((code) => !has(`errors.${code}`))).toEqual([])
  })

  it('has a label for every parameter, option and unit', () => {
    const keys = new Set<string>()
    for (const def of [...SOUND_PARAMS, ...EFFECTS_PARAMS, ...SETTINGS_PARAMS]) {
      keys.add(def.labelKey)
      for (const option of def.options ?? []) keys.add(option)
      for (let raw = def.min; raw <= def.max; raw++) {
        const display = def.format(raw)
        if (display.kind === 'option') keys.add(display.labelKey)
        expect(paramValue(t, display, 'en-GB')).not.toMatch(/{{|^params\.|^units\./)
      }
      for (const need of def.requires) keys.add(`firmware.requires.${need}`)
    }
    for (const unit of Object.keys(UNITS)) keys.add(`units.${unit}`)
    expect([...keys].filter((key) => !has(key))).toEqual([])
  })

  it('has a label for every patch bank', () => {
    expect(Object.values(PATCH_BANK_LABEL_KEYS).filter((key) => !has(key))).toEqual([])
    expect(tKey(t, PATCH_BANK_LABEL_KEYS.dx7)).toBe('DX7')
  })

  it('names notes with middle C as C4', () => {
    expect(noteName(60)).toBe('C4')
    expect(noteName(61)).toBe('C♯4')
    expect(noteName(72)).toBe('C5')
    expect(noteName(0)).toBe('C-1')
    expect(kitKeyName(12)).toBe('C5')
  })
})
