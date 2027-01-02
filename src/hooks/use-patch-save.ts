/**
 * Saving the user's versions of patches to a card: the MD-7's own over USB, or one in a reader.
 * Only the patches asked for are touched (`savePatchEdits`), and one the card has from somewhere
 * else is left until the user says which to keep.
 */
import { useCallback, useState } from 'react'

import type { CardController } from '@/hooks/use-card'
import { useLacksPatchEdits } from '@/hooks/use-firmware-check'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import type { PatchesActions, PatchesState } from '@/hooks/use-patches'
import type { DeviceErrorCode } from '@/lib/device/errors'
import { connectedUsbPort } from '@/lib/midi/detect'
import type { PatchVersionChange } from '@/lib/patches/card-patches'

/** Where one patch, or all of them, stands. */
export type PatchSaveStatus =
  /** As the factory made it, and not on a card. */
  | 'unchanged'
  | 'unsaved'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'noMd7'
  /** The MD-7 wouldn't play what was saved. */
  | 'oldFirmware'
  | 'noCard'
  | 'busy'

/** The statuses with nothing to press Save for. */
export const SAVE_OFF: ReadonlySet<PatchSaveStatus> = new Set([
  'unchanged',
  'saving',
  'saved',
  'oldFirmware',
  'busy',
])

interface SaveOptions {
  /** To the card in a reader. It asks for one if none is open. */
  folder?: boolean
  /** Over versions from somewhere else. */
  replace?: boolean
}

/** Patches whose version on the card came from somewhere else. */
export interface PatchConflict {
  indexes: readonly number[]
  /** The card's whole `patches.txt` is some other file. */
  foreign: boolean
  folder: boolean
}

export interface PatchSave {
  /** Patches with something to save. */
  unsaved: readonly PatchVersionChange[]
  /** Where patch `index` stands; with none, all of them together. */
  statusOf: (index?: number) => PatchSaveStatus
  conflict: PatchConflict | null
  failure: { indexes: readonly number[]; code: DeviceErrorCode } | null
  /** Where the last save went, until it's dismissed. */
  savedTo: 'usb' | 'folder' | null
  /** Saves these patches, or every one with something to save. */
  save: (indexes?: readonly number[], options?: SaveOptions) => Promise<void>
  /** Leaves these patches on the card as they are. */
  keep: (indexes: readonly number[]) => void
  dismiss: () => void
}

/** What a save that failed says about the MD-7 or its card. */
function failedStatus(code: DeviceErrorCode): PatchSaveStatus {
  if (code === 'device.no-card') return 'noCard'
  if (code === 'device.not-supported') return 'oldFirmware'
  return code === 'device.not-connected' || code.startsWith('midi.') ? 'noMd7' : 'failed'
}

export function usePatchSave({
  card,
  monitor,
  patches,
}: {
  card: CardController
  monitor: { state: MonitorState; actions: MonitorActions }
  patches: {
    state: Pick<PatchesState, 'versions' | 'loading'>
    actions: Pick<PatchesActions, 'markSaved'>
  }
}): PatchSave {
  const { versions, loading } = patches.state
  const [saving, setSaving] = useState<readonly number[] | null>(null)
  const [conflict, setConflict] = useState<PatchConflict | null>(null)
  const [failure, setFailure] = useState<PatchSave['failure']>(null)
  const [savedTo, setSavedTo] = useState<PatchSave['savedTo']>(null)
  const oldFirmware = useLacksPatchEdits(monitor.state)
  const usb = connectedUsbPort(monitor.state.inputs) ?? null
  // What went wrong with one MD-7 says nothing about the next one plugged in.
  const [lastUsb, setLastUsb] = useState(usb)
  if (usb !== lastUsb) {
    setLastUsb(usb)
    if (usb !== null) setFailure(null)
  }

  const unsaved = versions.filter(({ wire, saved }) => wire !== (saved ?? null))
  const { status, busy } = card.state

  const keep = (indexes: readonly number[]) =>
    setConflict((current) => {
      const left = current?.indexes.filter((index) => !indexes.includes(index)) ?? []
      return current && left.length > 0 ? { ...current, indexes: left } : null
    })

  const dismiss = useCallback(() => {
    setFailure(null)
    setSavedTo(null)
  }, [])

  return {
    unsaved,
    statusOf: (index) => {
      if (saving && (index === undefined || saving.includes(index))) return 'saving'
      const waiting = index === undefined ? unsaved : unsaved.filter((item) => item.index === index)
      if (waiting.length === 0) {
        const saved = versions.some((item) => index === undefined || item.index === index)
        return saved ? 'saved' : 'unchanged'
      }
      if (loading || busy !== null || status === 'opening' || status === 'loading') return 'busy'
      if (oldFirmware) return 'oldFirmware'
      if (failure && (index === undefined || failure.indexes.includes(index))) {
        return failedStatus(failure.code)
      }
      return usb === null ? 'noMd7' : 'unsaved'
    },
    conflict,
    failure,
    savedTo,
    save: async (indexes, { folder = false, replace = false } = {}) => {
      if (saving) return
      // A version the card has already is worth asking for again: another card may not have it.
      const changes = indexes
        ? versions.filter((item) => indexes.includes(item.index))
        : folder
          ? versions
          : unsaved
      if (changes.length === 0) return
      const numbers = changes.map(({ index }) => index)
      setFailure(null)
      setSavedTo(null)
      keep(numbers)
      // First, as the browser opens its folder picker only straight after a press.
      if (folder && (status !== 'ready' || card.state.viaDevice) && !(await card.actions.open())) {
        return
      }
      setSaving(numbers)
      // So the rest of the app finds the MD-7 too, where MIDI hasn't been asked for yet.
      if (!folder && monitor.state.access !== 'ready') await monitor.actions.connect()
      const result = await card.actions.savePatchEdits(changes, { folder, replace })
      if (result.status === 'failed') {
        setFailure({ indexes: numbers, code: result.code })
      } else {
        const { conflicts, foreign } = result
        const done = changes.filter(({ index }) => !conflicts.includes(index))
        await patches.actions.markSaved(done)
        if (conflicts.length > 0) setConflict({ indexes: conflicts, foreign, folder })
        if (done.length > 0) setSavedTo(folder ? 'folder' : 'usb')
      }
      setSaving(null)
    },
    keep,
    dismiss,
  }
}
