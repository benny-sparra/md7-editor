import { describe, expect, it } from 'vitest'

import { KIT_EMPTY, KIT_KEYS, type LoadInfo, type SlotRecord } from '@/lib/card/types'
import { kitSheet, sheetTrim } from './kit-sheet'

function record(slot: number, extra: Partial<SlotRecord> = {}): SlotRecord {
  return {
    slot,
    file: `kits/S${slot}.wav`,
    start: 0,
    end: 0,
    sample_rate_hz: 48_000,
    channels: 1,
    frames: 48_000,
    duration_ms: 1000,
    pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
    ...extra,
  }
}

function info(kit: number[], slots: SlotRecord[]): LoadInfo {
  return {
    version: 3,
    trim_unit: 'frames',
    kit: Array.from({ length: KIT_KEYS }, (_, key) => kit[key] ?? KIT_EMPTY),
    slots,
  }
}

describe('kitSheet', () => {
  it('lists each key with the slot it plays, and empty or unused keys without one', () => {
    const sheet = kitSheet(info([258, KIT_EMPTY, 300], [record(258)]))
    expect(sheet.keys).toHaveLength(KIT_KEYS)
    expect(sheet.keys[0]).toMatchObject({ key: 0, note: 60, slot: 258 })
    expect(sheet.keys[0].entry?.record.slot).toBe(258)
    expect(sheet.keys[1]).toMatchObject({ note: 61, slot: null, entry: null })
    // A key naming a slot with no record keeps the number, so the sheet can say it's unused.
    expect(sheet.keys[2]).toMatchObject({ slot: 300, entry: null })
    expect(sheet.keys[12]).toMatchObject({ note: 72, slot: null })
  })

  it('lists the slots in use by number, with the keys that play each', () => {
    const sheet = kitSheet(info([259, 258, 259], [record(259), record(258), record(260)]))
    expect(sheet.slots.map((entry) => entry.record.slot)).toEqual([258, 259, 260])
    expect(sheet.slots.map((entry) => entry.keys)).toEqual([[1], [0, 2], []])
  })

  it('reads tuning as a transpose from the native speed and the fine tune', () => {
    const tuned = record(258, { pitch: { mode: 'original', base_note: 72, fine_cents: -7 } })
    const [entry] = kitSheet(info([], [tuned])).slots
    expect(entry).toMatchObject({ semitones: 12, cents: -7 })
  })

  it('ignores kit entries past the thirteenth key', () => {
    const long = { ...info([258], [record(258)]), kit: [...info([258], []).kit, 258] }
    expect(kitSheet(long).slots[0].keys).toEqual([0])
  })
})

describe('sheetTrim', () => {
  it('reads end 0 as the end of the file', () => {
    expect(sheetTrim(record(258))).toEqual({ start: 0, end: 48_000, trimmed: false })
  })

  it('marks a slot that plays part of its file', () => {
    expect(sheetTrim(record(258, { start: 100 }))).toEqual({
      start: 100,
      end: 48_000,
      trimmed: true,
    })
    expect(sheetTrim(record(258, { end: 24_000 }))).toEqual({
      start: 0,
      end: 24_000,
      trimmed: true,
    })
  })

  it('keeps hostile trims inside the file', () => {
    expect(sheetTrim(record(258, { start: -5, end: 99_999 }))).toEqual({
      start: 0,
      end: 48_000,
      trimmed: false,
    })
    expect(sheetTrim(record(258, { start: 60_000, end: 10 }))).toEqual({
      start: 48_000,
      end: 48_000,
      trimmed: true,
    })
    expect(sheetTrim(record(258, { frames: -1, start: 3 }))).toEqual({
      start: 0,
      end: 0,
      trimmed: false,
    })
  })
})
