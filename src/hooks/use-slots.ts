/**
 * The slot list (docs/v1-spec.md §5.1): one row per slot 258–359, and the edits that change them.
 * Edits go through `useCard`, so they share its manifest, dirty state and validation.
 */
import { useCallback, useMemo, useRef, useState } from 'react'

import { baseName, parentPath } from '@/lib/card/card-store'
import { assignSlot, clearSlot, setTrim, setTune } from '@/lib/card/model'
import {
  KIT_FIRST_NOTE,
  LIMITS,
  SLOT_MAX,
  SLOT_MIN,
  type Issue,
  type SlotNumber,
  type SlotRecord,
} from '@/lib/card/types'
import { cardFileName } from '@/lib/device/card-file-name'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { WavInfo } from '@/lib/wav/types'
import type { CardController } from './use-card'

/** Where samples from the library go on the card by default (v1-spec §5.2). */
const DEFAULT_SAMPLE_FOLDER = 'samples'

interface SlotRow {
  slot: SlotNumber
  record: SlotRecord | null
  /** The file name as the device shows it: without its folder, cut to 20 characters. */
  displayName: string | null
  /** The file's header; `undefined` until read, `null` if it isn't a readable WAV. */
  wav: WavInfo | null | undefined
  /** Kit keys (0 = C4 … 12 = C5) that play this slot. */
  kitKeys: number[]
  /** Transpose in semitones, from `pitch.base_note` (ref 06 §6). */
  semitones: number
  cents: number
  issues: Issue[]
}

export interface SlotsActions {
  /** Puts a file already on the card in `slot`, reading its header first. */
  assign: (slot: SlotNumber, path: string) => Promise<boolean>
  /** Assigns a different file; trim and tuning reset, as `CMD_SLOT_SET` does (ref 06 §6). */
  replace: (slot: SlotNumber, path: string) => Promise<boolean>
  /** Copies a library sample onto the card (default folder `samples/`) and assigns it. */
  assignSample: (slot: SlotNumber, sampleId: string, folder?: string) => Promise<boolean>
  clear: (slot: SlotNumber) => void
  /** Trim in frames; `end` 0 means end of file. */
  trim: (slot: SlotNumber, start: number, end: number) => void
  tune: (slot: SlotNumber, semitones: number, cents: number) => void
}

export interface SlotsState {
  rows: SlotRow[]
  error: { code: DeviceErrorCode; slot: SlotNumber } | null
}

const displayName = (file: string) => baseName(file).slice(0, LIMITS.nameDisplayChars)

export function useSlots(card: CardController): { state: SlotsState; actions: SlotsActions } {
  const device = useDevice()
  const { info, entries, wav, issues } = card.state
  const { edit, probe, writeFile } = card.actions
  const [error, setError] = useState<SlotsState['error']>(null)
  // Paths written by `assignSample`. Several assigns in a row run before the card's entries update,
  // so each must also avoid the names the ones before it took.
  const written = useRef(new Set<string>())

  const rows = useMemo(() => {
    const paths = new Map<string, string>()
    for (const entry of entries) paths.set(entry.path.toLowerCase(), entry.path)
    const records = new Map(info.slots.map((record) => [record.slot, record]))
    const result: SlotRow[] = []
    for (let slot = SLOT_MIN; slot <= SLOT_MAX; slot++) {
      const record = records.get(slot) ?? null
      const path = record && paths.get(record.file.toLowerCase())
      result.push({
        slot,
        record,
        displayName: record && displayName(record.file),
        wav: path ? wav.get(path) : undefined,
        kitKeys: info.kit.flatMap((value, key) => (value === slot ? [key] : [])),
        semitones: record ? record.pitch.base_note - KIT_FIRST_NOTE : 0,
        cents: record ? record.pitch.fine_cents : 0,
        issues: issues.filter((issue) => issue.slot === slot),
      })
    }
    return result
  }, [info, entries, wav, issues])

  const assign = useCallback(
    async (slot: SlotNumber, path: string) => {
      setError(null)
      const header = (await probe([path])).get(path)
      if (!header) {
        setError({ code: 'wav.unreadable', slot })
        return false
      }
      edit((current) => assignSlot(current, slot, path, header))
      return true
    },
    [edit, probe],
  )

  const assignSample = useCallback(
    async (slot: SlotNumber, sampleId: string, folder = DEFAULT_SAMPLE_FOLDER) => {
      setError(null)
      let sample
      let bytes
      try {
        sample = await device.library.get(sampleId)
        bytes = sample && (await device.library.readMd7(sampleId))
      } catch (failure) {
        setError({ code: toDeviceErrorCode(failure), slot })
        return false
      }
      if (!sample || !bytes) {
        setError({ code: 'workspace.not-found', slot })
        return false
      }
      const taken = [...card.state.entries.map((entry) => entry.path), ...written.current]
        .filter((path) => parentPath(path) === folder)
        .map(baseName)
      const path = cardFileName(sample.name, folder, taken)
      written.current.add(path)
      const header = await writeFile(path, bytes)
      // A failed write is reported in the card's error.
      if (header === undefined) return false
      edit((current) => assignSlot(current, slot, path, header ?? sample.md7.info))
      return true
    },
    [card.state.entries, device, edit, writeFile],
  )

  const actions = useMemo<SlotsActions>(
    () => ({
      assign,
      replace: assign,
      assignSample,
      clear: (slot) => edit((current) => clearSlot(current, slot)),
      trim: (slot, start, end) => edit((current) => setTrim(current, slot, start, end)),
      tune: (slot, semitones, cents) => edit((current) => setTune(current, slot, semitones, cents)),
    }),
    [assign, assignSample, edit],
  )
  return { state: { rows, error }, actions }
}
