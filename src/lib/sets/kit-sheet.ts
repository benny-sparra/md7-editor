/**
 * The rows of a Set's printable kit sheet (docs/plan/unblocked-work.md §10): what each kit key
 * plays, and every user patch with its tuning and trim. Plain data; the sheet's component words it.
 */
import {
  KIT_EMPTY,
  KIT_FIRST_NOTE,
  KIT_KEYS,
  type LoadInfo,
  type SlotNumber,
  type SlotRecord,
} from '@/lib/card/types'

export interface SheetTrim {
  /** First frame played. */
  start: number
  /** Frame after the last one played, with the card's `end: 0` resolved to the file's length. */
  end: number
  /** True when the slot plays less than the whole file. */
  trimmed: boolean
}

export interface SheetSlot {
  record: SlotRecord
  /** Kit keys that play this slot, 0 = C4 … 12 = C5. */
  keys: number[]
  /** Transpose from the native speed (`base_note` − 60) and the fine tune. */
  semitones: number
  cents: number
  trim: SheetTrim
}

interface SheetKey {
  /** 0 = C4 … 12 = C5. */
  key: number
  note: number
  /** `null` for an empty key. */
  slot: SlotNumber | null
  /** `null` when the key is empty or names a slot with no record. */
  entry: SheetSlot | null
}

export interface KitSheet {
  keys: SheetKey[]
  /** The slots in use, by slot number: the MD-7's user patches. */
  slots: SheetSlot[]
}

export function sheetTrim(record: SlotRecord): SheetTrim {
  const frames = Math.max(0, record.frames)
  const start = Math.min(Math.max(0, record.start), frames)
  const end = record.end > 0 ? Math.min(Math.max(record.end, start), frames) : frames
  return { start, end, trimmed: start > 0 || end < frames }
}

export function kitSheet(info: LoadInfo): KitSheet {
  const slots = [...info.slots]
    .sort((a, b) => a.slot - b.slot)
    .map((record): SheetSlot => ({
      record,
      keys: info.kit.flatMap((value, key) =>
        key < KIT_KEYS && value === record.slot ? [key] : [],
      ),
      semitones: record.pitch.base_note - KIT_FIRST_NOTE,
      cents: record.pitch.fine_cents,
      trim: sheetTrim(record),
    }))
  const bySlot = new Map(slots.map((entry) => [entry.record.slot, entry]))
  const keys = Array.from({ length: KIT_KEYS }, (_, key): SheetKey => {
    const value = info.kit[key] ?? KIT_EMPTY
    const slot = value === KIT_EMPTY ? null : value
    return {
      key,
      note: KIT_FIRST_NOTE + key,
      slot,
      entry: (slot !== null && bySlot.get(slot)) || null,
    }
  })
  return { keys, slots }
}
