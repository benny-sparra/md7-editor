/**
 * The slot list (docs/v1-spec.md §5.1): one row per slot 258–359, and the edits that change them.
 * Edits go to the active Set through `useSet`, so they share its autosave and validation; WAV
 * headers come from the Library samples the Set uses, not from a card.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { baseName, parentPath } from '@/lib/card/card-store'
import { assignSlot, clearSlot, setTrim, setTune, swapSlotAudio } from '@/lib/card/model'
import {
  KIT_FIRST_NOTE,
  LIMITS,
  SLOT_MAX,
  SLOT_MIN,
  type Issue,
  type SlotNumber,
  type SlotRecord,
} from '@/lib/card/types'
import { cardFileName, sampleFolder } from '@/lib/device/card-file-name'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { ControlUse } from '@/lib/sets/set-history'
import type { FrameRange, WavInfo } from '@/lib/wav/types'
import type { SetController } from './use-set'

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
  /** The slot's file is starred. Stars follow the file, not the slot. */
  favourite: boolean
}

export interface SlotsActions {
  /** Puts a file the Set already holds in `slot`. */
  assign: (slot: SlotNumber, path: string) => Promise<boolean>
  /** Assigns a different file; trim and tuning reset, as `CMD_SLOT_SET` does (ref 06 §6). */
  replace: (slot: SlotNumber, path: string) => Promise<boolean>
  /**
   * Gives a Library sample a card path in the Set and assigns it. Apply copies it to the card. With
   * no folder it goes in `samples/`, or once that holds the 32 entries the device lists, the first
   * of `samples-2/`, `samples-3/`… with room.
   */
  assignSample: (slot: SlotNumber, sampleId: string, folder?: string) => Promise<boolean>
  /**
   * Points `slot` at an edit of its file, already bound in the Set: unlike `replace`, the pitch
   * stays, and the trim is `trim` (frames of the new file, `end` 0 for the end of the file).
   */
  swapAudio: (slot: SlotNumber, path: string, wav: WavInfo, trim: FrameRange) => void
  clear: (slot: SlotNumber) => void
  /** Trim in frames; `end` 0 means end of file. `from` is the control it was set with. */
  trim: (slot: SlotNumber, start: number, end: number, from?: ControlUse) => void
  tune: (slot: SlotNumber, semitones: number, cents: number, from?: ControlUse) => void
  /** Makes every edit until `run` is done one step to undo. */
  asOneStep: SetController['actions']['asOneStep']
  /** Stars or unstars the file in `slot`; a failure leaves the old star showing. */
  toggleFavourite: (slot: SlotNumber) => Promise<boolean>
}

export interface SlotsState {
  rows: SlotRow[]
  /** `slot` is null when the error isn't about one slot, such as reading the favourites. */
  error: { code: DeviceErrorCode; slot: SlotNumber | null } | null
}

export const displayName = (file: string) => baseName(file).slice(0, LIMITS.nameDisplayChars)

export function useSlots(set: SetController): { state: SlotsState; actions: SlotsActions } {
  const device = useDevice()
  const { info, paths: setPaths, wav, issues } = set.state
  const { edit, asOneStep, bindSample } = set.actions
  const [error, setError] = useState<SlotsState['error']>(null)
  // Paths taken by `assignSample`. Several assigns in a row run before the Set's state updates,
  // so each must also avoid the names the ones before it took.
  const written = useRef(new Set<string>())
  const [favourites, setFavourites] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const all = await device.sampleFavourites.all()
        if (live) setFavourites(new Set(all))
      } catch (failure) {
        if (live) setError({ code: toDeviceErrorCode(failure), slot: null })
      }
    })()
    return () => {
      live = false
    }
  }, [device])

  const rows = useMemo(() => {
    const records = new Map(info.slots.map((record) => [record.slot, record]))
    const result: SlotRow[] = []
    for (let slot = SLOT_MIN; slot <= SLOT_MAX; slot++) {
      const record = records.get(slot) ?? null
      result.push({
        slot,
        record,
        displayName: record && displayName(record.file),
        wav: record ? wav.get(record.file.toLowerCase()) : undefined,
        kitKeys: info.kit.flatMap((value, key) => (value === slot ? [key] : [])),
        semitones: record ? record.pitch.base_note - KIT_FIRST_NOTE : 0,
        cents: record ? record.pitch.fine_cents : 0,
        issues: issues.filter((issue) => issue.slot === slot),
        favourite: Boolean(record && favourites.has(record.file.toLowerCase())),
      })
    }
    return result
  }, [info, wav, issues, favourites])

  const assign = useCallback(
    async (slot: SlotNumber, path: string) => {
      setError(null)
      const header = wav.get(path.toLowerCase())
      if (!header) {
        setError({ code: header === null ? 'workspace.not-found' : 'wav.unreadable', slot })
        return false
      }
      edit((current) => assignSlot(current, slot, path, header))
      return true
    },
    [edit, wav],
  )

  const assignSample = useCallback(
    async (slot: SlotNumber, sampleId: string, chosenFolder?: string) => {
      setError(null)
      let sample
      try {
        sample = await device.library.get(sampleId)
      } catch (failure) {
        setError({ code: toDeviceErrorCode(failure), slot })
        return false
      }
      if (!sample) {
        setError({ code: 'workspace.not-found', slot })
        return false
      }
      const paths = [...setPaths, ...written.current]
      const folder = chosenFolder ?? sampleFolder(paths, DEFAULT_SAMPLE_FOLDER)
      const taken = paths.filter((path) => parentPath(path) === folder).map(baseName)
      const path = cardFileName(sample.name, folder, taken)
      written.current.add(path)
      bindSample(path, sample.id)
      edit((current) => assignSlot(current, slot, path, sample.md7.info))
      return true
    },
    [bindSample, device, edit, setPaths],
  )

  const toggleFavourite = useCallback(
    async (slot: SlotNumber) => {
      const file = info.slots.find((record) => record.slot === slot)?.file.toLowerCase()
      if (!file) return false
      const favourite = !favourites.has(file)
      setError(null)
      try {
        await device.sampleFavourites.set(file, favourite)
      } catch (failure) {
        setError({ code: toDeviceErrorCode(failure), slot })
        return false
      }
      setFavourites((current) => {
        const next = new Set(current)
        if (favourite) next.add(file)
        else next.delete(file)
        return next
      })
      return true
    },
    [device, favourites, info.slots],
  )

  const actions = useMemo<SlotsActions>(
    () => ({
      assign,
      replace: assign,
      assignSample,
      swapAudio: (slot, path, header, trim) =>
        edit((current) => swapSlotAudio(current, slot, path, header, trim)),
      clear: (slot) => edit((current) => clearSlot(current, slot)),
      trim: (slot, start, end, from) => edit((current) => setTrim(current, slot, start, end), from),
      tune: (slot, semitones, cents, from) =>
        edit((current) => setTune(current, slot, semitones, cents), from),
      asOneStep,
      toggleFavourite,
    }),
    [asOneStep, assign, assignSample, edit, toggleFavourite],
  )
  return { state: { rows, error }, actions }
}
