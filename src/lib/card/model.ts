/**
 * Immutable edits to a `LoadInfo`. Each returns a new manifest and leaves its input alone.
 * Out-of-range arguments are programming errors, not card issues, so they throw `RangeError`.
 *
 * The rules follow the firmware's `CMD_SLOT_SET`, `CMD_TRIM_SET`, `CMD_SLOT_PITCH_SET` and
 * `CMD_KIT_SET` (ref 06 §5–6).
 */
import { isSlotNumber } from '@/lib/card/parse'
import {
  KIT_EMPTY,
  KIT_FIRST_NOTE,
  KIT_KEYS,
  LIMITS,
  SLOT_MAX,
  SLOT_MIN,
  type LoadInfo,
  type SlotNumber,
  type SlotPitch,
  type SlotRecord,
} from '@/lib/card/types'
import type { WavInfo } from '@/lib/wav/types'

const defaultPitch = (): SlotPitch => ({
  mode: 'original',
  base_note: KIT_FIRST_NOTE,
  fine_cents: 0,
})

/** `floor(frames × 1000 / rate)`, or 0 when the rate is unknown. */
function durationMs(frames: number, rate: number): number {
  return rate > 0 ? Math.floor((frames * 1000) / rate) : 0
}

function withDuration(record: SlotRecord): SlotRecord {
  return { ...record, duration_ms: durationMs(record.frames, record.sample_rate_hz) }
}

function assertSlot(slot: number): void {
  if (!isSlotNumber(slot)) throw new RangeError(`slot ${slot} is outside ${SLOT_MIN}..${SLOT_MAX}`)
}

function assertInt(name: string, value: number, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} ${value} is outside ${min}..${max}`)
  }
}

function findSlot(info: LoadInfo, slot: number): SlotRecord {
  assertSlot(slot)
  const record = info.slots.find((item) => item.slot === slot)
  if (!record) throw new RangeError(`slot ${slot} is empty`)
  return record
}

function replaceSlot(info: LoadInfo, record: SlotRecord): LoadInfo {
  const slots = info.slots.filter((item) => item.slot !== record.slot)
  slots.push(withDuration(record))
  slots.sort((a, b) => a.slot - b.slot)
  return { ...info, kit: [...info.kit], slots }
}

/**
 * Puts `file` in `slot` with the measured format from `wav`. Re-assigning the same file keeps its
 * trim and pitch; a different file resets them.
 */
export function assignSlot(info: LoadInfo, slot: SlotNumber, file: string, wav: WavInfo): LoadInfo {
  assertSlot(slot)
  if (file === '') throw new RangeError('file is empty')
  const existing = info.slots.find((item) => item.slot === slot)
  const keep = existing?.file === file
  return replaceSlot(info, {
    slot,
    file,
    start: keep ? existing.start : 0,
    end: keep ? existing.end : 0,
    sample_rate_hz: wav.sampleRate,
    channels: wav.channels,
    frames: wav.frames,
    duration_ms: 0,
    pitch: keep ? { ...existing.pitch } : defaultPitch(),
  })
}

/**
 * Points `slot` at a new file made by editing its old one (docs/plan/sample-editing.md §5): the
 * pitch stays, and the trim is the one the edit mapped, in the new file's frames (`end` 0 means
 * the end of the file).
 */
export function swapSlotAudio(
  info: LoadInfo,
  slot: SlotNumber,
  file: string,
  wav: WavInfo,
  trim: { start: number; end: number },
): LoadInfo {
  const record = findSlot(info, slot)
  if (file === '') throw new RangeError('file is empty')
  assertInt('start', trim.start, 0, Math.max(wav.frames - 1, 0))
  if (trim.end !== 0) assertInt('end', trim.end, trim.start + 1, wav.frames)
  return replaceSlot(info, {
    ...record,
    file,
    start: trim.start,
    end: trim.end,
    sample_rate_hz: wav.sampleRate,
    channels: wav.channels,
    frames: wav.frames,
    pitch: { ...record.pitch },
  })
}

/** Empties `slot` and unassigns every kit key that pointed at it. */
export function clearSlot(info: LoadInfo, slot: SlotNumber): LoadInfo {
  assertSlot(slot)
  return {
    ...info,
    kit: info.kit.map((value) => (value === slot ? KIT_EMPTY : value)),
    slots: info.slots.filter((item) => item.slot !== slot).map(withDuration),
  }
}

/** Sets the trim in frames. `end` 0 means the end of the file; otherwise `start < end ≤ frames`. */
export function setTrim(info: LoadInfo, slot: SlotNumber, start: number, end: number): LoadInfo {
  const record = findSlot(info, slot)
  const frames = record.frames
  assertInt('start', start, 0, Math.max(frames - 1, 0))
  if (end !== 0) assertInt('end', end, start + 1, frames)
  return replaceSlot(info, { ...record, start, end })
}

/** Sets tuning as a transpose from native speed: `base_note = 60 + semitones`. */
export function setTune(
  info: LoadInfo,
  slot: SlotNumber,
  semitones: number,
  cents: number,
): LoadInfo {
  const record = findSlot(info, slot)
  assertInt('semitones', semitones, -LIMITS.tuneSemitones, LIMITS.tuneSemitones)
  assertInt('cents', cents, -LIMITS.tuneCents, LIMITS.tuneCents)
  return replaceSlot(info, {
    ...record,
    pitch: { ...record.pitch, base_note: KIT_FIRST_NOTE + semitones, fine_cents: cents },
  })
}

/** Points kit `key` (0 = C4 … 12 = C5) at `slot`. The firmware allows an empty slot. */
export function setKitKey(info: LoadInfo, key: number, slot: SlotNumber): LoadInfo {
  assertInt('key', key, 0, KIT_KEYS - 1)
  assertSlot(slot)
  const kit = [...info.kit]
  kit[key] = slot
  return { ...info, kit, slots: info.slots.map(withDuration) }
}

export function clearKitKey(info: LoadInfo, key: number): LoadInfo {
  assertInt('key', key, 0, KIT_KEYS - 1)
  const kit = [...info.kit]
  kit[key] = KIT_EMPTY
  return { ...info, kit, slots: info.slots.map(withDuration) }
}

/** Puts each of `slots` not on a key yet onto the next empty key, until the keys run out. */
export function fillEmptyKeys(info: LoadInfo, slots: readonly SlotNumber[]): LoadInfo {
  const waiting = slots.filter((slot) => !info.kit.includes(slot))
  let next = info
  for (let key = 0; key < KIT_KEYS && waiting.length > 0; key++) {
    if ((next.kit[key] ?? KIT_EMPTY) === KIT_EMPTY) next = setKitKey(next, key, waiting.shift()!)
  }
  return next
}

/** The lowest slot without a record, or `undefined` when all are used. */
export function firstFreeSlot(info: LoadInfo): SlotNumber | undefined {
  const used = new Set(info.slots.map((item) => item.slot))
  for (let slot = SLOT_MIN; slot <= SLOT_MAX; slot++) if (!used.has(slot)) return slot
  return undefined
}

/** Why samples can't be placed on the kit. */
export type PlaceIssueCode =
  /** Fewer free slots than samples. */
  | 'kit.not-enough-slots'
  /** Fewer keys from the first key to the top than samples. */
  | 'kit.not-enough-keys'

/**
 * Where `count` samples go when placed on the kit from `firstKey` (0 = C4) upwards
 * (docs/plan/loop-slicing.md §6.4): the lowest free slots and consecutive keys, all or none.
 */
export function planKitPlacement(
  info: LoadInfo,
  count: number,
  firstKey = 0,
): { slots: SlotNumber[]; keys: number[] } | PlaceIssueCode {
  assertInt('key', firstKey, 0, KIT_KEYS - 1)
  if (firstKey + count > KIT_KEYS) return 'kit.not-enough-keys'
  const slots = planFreeSlots(info, count)
  if (typeof slots === 'string') return slots
  return { slots, keys: Array.from({ length: count }, (_, index) => firstKey + index) }
}

/**
 * The lowest `count` free slots, for samples going onto keys the caller chose (docs/plan/tagging.md
 * §7), all or none.
 */
export function planFreeSlots(info: LoadInfo, count: number): SlotNumber[] | PlaceIssueCode {
  const used = new Set(info.slots.map((item) => item.slot))
  const slots: SlotNumber[] = []
  for (let slot = SLOT_MIN; slot <= SLOT_MAX && slots.length < count; slot++) {
    if (!used.has(slot)) slots.push(slot)
  }
  return slots.length < count ? 'kit.not-enough-slots' : slots
}
