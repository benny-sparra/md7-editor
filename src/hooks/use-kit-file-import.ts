/**
 * Adds files from the computer to the Pads screen's sample list: into the Library as an import on
 * the Samples screen would, then each into a free slot unless a slot already plays it. Which pad
 * a sample goes on is the user's choice afterwards.
 */
import { useEffect, useRef, useState } from 'react'

import { planFreeSlots } from '@/lib/card/model'
import type { DeviceErrorCode } from '@/lib/device/errors'
import { useImport, type ImportSource } from './use-import'
import type { SetController } from './use-set'
import type { SlotsActions } from './use-slots'
import { useWorkspace } from './use-workspace'

export function useKitFileImport(
  set: SetController,
  slotActions: SlotsActions,
  /** How many new samples took a slot: 0 when the Set already had them all. */
  onAdded: (count: number) => void,
) {
  const { state, actions } = useImport()
  const workspace = useWorkspace()
  const { assignSample } = slotActions
  const pending = useRef(false)
  const askedPersist = useRef(false)
  const [error, setError] = useState<DeviceErrorCode | 'kit.not-enough-slots' | null>(null)

  useEffect(() => {
    if (!pending.current || state.busy || state.items.length === 0) return
    pending.current = false
    void (async () => {
      const failed = state.items.find((item) => !item.sample)
      if (failed) setError(failed.error ?? null)
      const imported = new Set(state.items.flatMap((item) => item.sample?.id ?? []))
      if (imported.size === 0) return
      const inSet = new Set(
        set.state.info.slots.map((record) => set.state.files[record.file.toLowerCase()]),
      )
      const fresh = [...imported].filter((id) => !inSet.has(id))
      const slots = planFreeSlots(set.state.info, fresh.length)
      if (typeof slots === 'string') return setError('kit.not-enough-slots')
      for (const [index, sampleId] of fresh.entries()) {
        // The slots' own error says why one couldn't be written.
        if (!(await assignSample(slots[index], sampleId))) return
      }
      onAdded(fresh.length)
    })()
  }, [state.busy, state.items, set.state, assignSample, onAdded])

  return {
    busy: state.busy,
    error,
    add: (files: readonly ImportSource[]) => {
      if (files.length === 0) return
      setError(null)
      pending.current = true
      if (!askedPersist.current && !workspace.state.usage?.persisted) {
        askedPersist.current = true
        void workspace.actions.requestPersistence()
      }
      actions.clearFinished()
      actions.add(files, { suggestRoles: true })
    },
  }
}
