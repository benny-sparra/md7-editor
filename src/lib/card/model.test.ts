import { describe, expect, it } from 'vitest'

import {
  assignSlot,
  clearKitKey,
  clearSlot,
  fillEmptyKeys,
  firstFreeSlot,
  planFreeSlots,
  planKitPlacement,
  setKitKey,
  setTrim,
  setTune,
  swapSlotAudio,
} from '@/lib/card/model'
import { emptyLoadInfo, parseLoadInfo } from '@/lib/card/parse'
import { KIT_EMPTY, MANIFEST_PATH, SLOT_COUNT, SLOT_MIN, type LoadInfo } from '@/lib/card/types'
import type { WavInfo } from '@/lib/wav/types'
import { firmwareExampleCard, typicalCard, type CardFixture } from '@/test/fixtures/cards'

const load = (card: CardFixture): LoadInfo => {
  const file = card.files.find(([path]) => path === MANIFEST_PATH)
  return parseLoadInfo(String(file?.[1])).info
}

const wav = (frames: number, sampleRate = 48_000, channels = 1): WavInfo => ({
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

describe('assignSlot', () => {
  it('adds a record with measured format, sorted by slot', () => {
    const info = assignSlot(load(firmwareExampleCard()), 300, 'loops/x.wav', wav(44_100, 44_100, 2))
    expect(info.slots.map((slot) => slot.slot)).toEqual([258, 259, 300])
    expect(info.slots[2]).toEqual({
      slot: 300,
      file: 'loops/x.wav',
      start: 0,
      end: 0,
      sample_rate_hz: 44_100,
      channels: 2,
      frames: 44_100,
      duration_ms: 1000,
      pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
    })
  })

  it('keeps trim and pitch when the file is the same', () => {
    const before = load(firmwareExampleCard())
    const info = assignSlot(before, 259, 'MIC_TAKE_03.WAV', wav(150_000))
    expect(info.slots[1]).toMatchObject({
      start: 1200,
      end: 96_000,
      frames: 150_000,
      duration_ms: 3125,
      pitch: { mode: 'key-track', base_note: 62, fine_cents: -15 },
    })
  })

  it('resets trim and pitch for a new file', () => {
    const info = assignSlot(load(firmwareExampleCard()), 259, 'other.wav', wav(4800))
    expect(info.slots[1]).toMatchObject({
      start: 0,
      end: 0,
      pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
    })
  })

  it('does not change its input', () => {
    const before = load(firmwareExampleCard())
    const copy = structuredClone(before)
    assignSlot(before, 259, 'other.wav', wav(4800))
    expect(before).toEqual(copy)
  })

  it('rejects slots outside the range and empty files', () => {
    expect(() => assignSlot(emptyLoadInfo(), 257, 'a.wav', wav(1))).toThrow(RangeError)
    expect(() => assignSlot(emptyLoadInfo(), 360, 'a.wav', wav(1))).toThrow(RangeError)
    expect(() => assignSlot(emptyLoadInfo(), 258, '', wav(1))).toThrow(RangeError)
  })

  it('writes a zero duration when the rate is zero', () => {
    expect(assignSlot(emptyLoadInfo(), 258, 'a.wav', wav(10, 0)).slots[0].duration_ms).toBe(0)
  })
})

describe('swapSlotAudio', () => {
  it('points the slot at the new file with its pitch kept and the given trim', () => {
    const before = load(typicalCard())
    const tuned = before.slots.find((slot) => slot.slot === 263)!
    const info = swapSlotAudio(before, 263, 'kits/perc/CONGA_HI-edit.wav', wav(500), {
      start: 10,
      end: 400,
    })
    expect(info.slots.find((slot) => slot.slot === 263)).toEqual({
      ...tuned,
      file: 'kits/perc/CONGA_HI-edit.wav',
      start: 10,
      end: 400,
      frames: 500,
      sample_rate_hz: 48_000,
      channels: 1,
      duration_ms: 10,
    })
  })

  it('rejects a trim outside the new file and a slot with no file', () => {
    const info = load(typicalCard())
    expect(() => swapSlotAudio(info, 263, 'a.wav', wav(100), { start: 0, end: 101 })).toThrow(
      RangeError,
    )
    expect(() => swapSlotAudio(info, 300, 'a.wav', wav(100), { start: 0, end: 0 })).toThrow(
      RangeError,
    )
  })
})

describe('clearSlot', () => {
  it('removes the record and the kit keys that point at it', () => {
    const info = clearSlot(load(typicalCard()), 259)
    expect(info.slots.some((slot) => slot.slot === 259)).toBe(false)
    expect(info.kit.slice(0, 3)).toEqual([258, KIT_EMPTY, 260])
  })

  it('rejects slots outside the range', () => {
    expect(() => clearSlot(emptyLoadInfo(), 400)).toThrow(RangeError)
  })
})

describe('setTrim', () => {
  const info = load(firmwareExampleCard())

  it('sets start and end and recomputes the duration', () => {
    const corrupt = { ...info, slots: info.slots.map((slot) => ({ ...slot, duration_ms: 1 })) }
    const next = setTrim(corrupt, 258, 100, 21_600)
    expect(next.slots[0]).toMatchObject({ start: 100, end: 21_600, duration_ms: 450 })
    expect(setTrim(info, 258, 100, 0).slots[0].end).toBe(0)
  })

  it.each([
    [-1, 0],
    [1.5, 0],
    [21_600, 0],
    [100, 100],
    [200, 100],
    [0, 21_601],
  ])('rejects start %d, end %d', (start, end) => {
    expect(() => setTrim(info, 258, start, end)).toThrow(RangeError)
  })

  it('rejects an empty slot', () => {
    expect(() => setTrim(info, 300, 0, 0)).toThrow(RangeError)
  })
})

describe('setTune', () => {
  const info = load(firmwareExampleCard())

  it('stores semitones as a transpose from note 60 and keeps the mode', () => {
    expect(setTune(info, 259, -24, 100).slots[1].pitch).toEqual({
      mode: 'key-track',
      base_note: 36,
      fine_cents: 100,
    })
    expect(setTune(info, 258, 24, -100).slots[0].pitch.base_note).toBe(84)
  })

  it.each([
    [25, 0],
    [-25, 0],
    [0, 101],
    [0, -101],
    [0.5, 0],
  ])('rejects %d semitones, %d cents', (semitones, cents) => {
    expect(() => setTune(info, 258, semitones, cents)).toThrow(RangeError)
  })
})

describe('kit keys', () => {
  const info = load(firmwareExampleCard())

  it('sets and clears a key', () => {
    const set = setKitKey(info, 12, 258)
    expect(set.kit[12]).toBe(258)
    expect(info.kit[12]).toBe(KIT_EMPTY)
    expect(clearKitKey(set, 12).kit[12]).toBe(KIT_EMPTY)
  })

  it.each([
    [-1, 258],
    [13, 258],
    [0, 257],
    [0, KIT_EMPTY],
  ])('rejects key %d, slot %d', (key, slot) => {
    expect(() => setKitKey(info, key, slot)).toThrow(RangeError)
  })

  it('rejects a key outside the kit when clearing', () => {
    expect(() => clearKitKey(info, 13)).toThrow(RangeError)
  })
})

describe('fillEmptyKeys', () => {
  it('fills empty keys in order, skipping slots already on one', () => {
    const info = setKitKey(emptyLoadInfo(), 1, 260)
    expect(fillEmptyKeys(info, [258, 260, 261]).kit.slice(0, 4)).toEqual([258, 260, 261, KIT_EMPTY])
  })

  it('stops when the keys run out', () => {
    const slots = Array.from({ length: 20 }, (_, index) => SLOT_MIN + index)
    expect(fillEmptyKeys(emptyLoadInfo(), slots).kit).toEqual(slots.slice(0, 13))
  })
})

describe('firstFreeSlot', () => {
  it('finds the lowest unused slot', () => {
    expect(firstFreeSlot(emptyLoadInfo())).toBe(SLOT_MIN)
    expect(firstFreeSlot(load(firmwareExampleCard()))).toBe(260)
  })

  it('returns undefined when every slot is used', () => {
    let info = emptyLoadInfo()
    for (let index = 0; index < SLOT_COUNT; index++) {
      info = assignSlot(info, SLOT_MIN + index, `${index}.wav`, wav(1))
    }
    expect(firstFreeSlot(info)).toBeUndefined()
  })
})

describe('planKitPlacement', () => {
  it('takes the lowest free slots and consecutive keys from the first key', () => {
    // The firmware example uses slots 258 and 259.
    expect(planKitPlacement(load(firmwareExampleCard()), 3)).toEqual({
      slots: [260, 261, 262],
      keys: [0, 1, 2],
    })
    expect(planKitPlacement(emptyLoadInfo(), 2, 11)).toEqual({
      slots: [SLOT_MIN, SLOT_MIN + 1],
      keys: [11, 12],
    })
  })

  it('places nothing when keys or slots run out', () => {
    expect(planKitPlacement(emptyLoadInfo(), 14)).toBe('kit.not-enough-keys')
    expect(planKitPlacement(emptyLoadInfo(), 3, 11)).toBe('kit.not-enough-keys')
    let info = emptyLoadInfo()
    for (let index = 0; index < SLOT_COUNT - 2; index++) {
      info = assignSlot(info, SLOT_MIN + index, `${index}.wav`, wav(1))
    }
    expect(planKitPlacement(info, 2)).toEqual({ slots: [358, 359], keys: [0, 1] })
    expect(planKitPlacement(info, 3)).toBe('kit.not-enough-slots')
  })
})

describe('planFreeSlots', () => {
  it('takes the lowest free slots, all or none', () => {
    expect(planFreeSlots(load(firmwareExampleCard()), 2)).toEqual([260, 261])
    expect(planFreeSlots(emptyLoadInfo(), 0)).toEqual([])
    let info = emptyLoadInfo()
    for (let index = 0; index < SLOT_COUNT - 1; index++) {
      info = assignSlot(info, SLOT_MIN + index, `${index}.wav`, wav(1))
    }
    expect(planFreeSlots(info, 1)).toEqual([359])
    expect(planFreeSlots(info, 2)).toBe('kit.not-enough-slots')
  })
})
