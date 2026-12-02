/** The 13-pad kit (docs/v1-spec.md §6): `kit[0..12]` = notes 60..72, 65535 = empty (ref 06 §6). */
import { useMemo } from 'react'

import { baseName } from '@/lib/card/card-store'
import { clearKitKey, setKitKey } from '@/lib/card/model'
import {
  KIT_EMPTY,
  KIT_FIRST_NOTE,
  KIT_KEYS,
  LIMITS,
  type SlotNumber,
  type SlotRecord,
} from '@/lib/card/types'
import type { CardController } from './use-card'

export interface KitPad {
  /** 0 = C4 … 12 = C5. */
  key: number
  note: number
  /** The five accidentals sit on the top row of the key bed. */
  black: boolean
  /** `null` for an empty pad. */
  slot: SlotNumber | null
  /** The slot's record; `null` when the pad is empty or points at an unused slot. */
  record: SlotRecord | null
  displayName: string | null
}

export interface KitActions {
  assign: (key: number, slot: SlotNumber) => void
  clear: (key: number) => void
}

const BLACK_KEYS = new Set([1, 3, 6, 8, 10])

export function useKit(card: CardController): { state: { pads: KitPad[] }; actions: KitActions } {
  const { info } = card.state
  const { edit } = card.actions

  const pads = useMemo(() => {
    const records = new Map(info.slots.map((record) => [record.slot, record]))
    return Array.from({ length: KIT_KEYS }, (_, key): KitPad => {
      const value = info.kit[key] ?? KIT_EMPTY
      const slot = value === KIT_EMPTY ? null : value
      const record = (slot !== null && records.get(slot)) || null
      return {
        key,
        note: KIT_FIRST_NOTE + key,
        black: BLACK_KEYS.has(key),
        slot,
        record,
        displayName: record && baseName(record.file).slice(0, LIMITS.nameDisplayChars),
      }
    })
  }, [info])

  const actions = useMemo<KitActions>(
    () => ({
      assign: (key, slot) => edit((current) => setKitKey(current, key, slot)),
      clear: (key) => edit((current) => clearKitKey(current, key)),
    }),
    [edit],
  )
  return { state: { pads }, actions }
}
