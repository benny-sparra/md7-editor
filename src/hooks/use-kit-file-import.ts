/**
 * Puts a file from the computer straight onto a kit key: into the Library as an import on the
 * Samples screen would, then into a free slot, or the slot that already plays it.
 */
import { useEffect, useRef, useState } from 'react'

import type { DeviceErrorCode } from '@/lib/device/errors'
import type { SlotNumber } from '@/lib/card/types'
import { useImport, type ImportSource } from './use-import'
import { usePlaceOnKit } from './use-place-on-kit'
import type { SetController } from './use-set'
import type { SlotsActions } from './use-slots'
import { useWorkspace } from './use-workspace'

export function useKitFileImport(
  set: SetController,
  slotActions: SlotsActions,
  assign: (key: number, slot: SlotNumber) => void,
) {
  const { state, actions } = useImport()
  const workspace = useWorkspace()
  const place = usePlaceOnKit(set, slotActions)
  const target = useRef(0)
  const handled = useRef(-1)
  const askedPersist = useRef(false)
  const [error, setError] = useState<DeviceErrorCode | 'kit.not-enough-slots' | null>(null)
  const item = state.items.at(-1)

  useEffect(() => {
    if (!item || item.id === handled.current) return
    const { sample, status } = item
    if (status !== 'error' && status !== 'done' && status !== 'duplicate') return
    handled.current = item.id
    void (async () => {
      if (!sample) {
        setError(item.error ?? null)
        return
      }
      const existing = set.state.info.slots.find(
        (record) => set.state.files[record.file.toLowerCase()] === sample.id,
      )
      if (existing) return assign(target.current, existing.slot)
      const result = await place([sample.id], { firstKey: target.current })
      // One file onto a key that exists, so slots are all that can run out.
      if (typeof result === 'string') setError('kit.not-enough-slots')
    })()
  }, [item, set.state, assign, place])

  return {
    busy: state.busy,
    error,
    add: (file: ImportSource, key: number) => {
      setError(null)
      target.current = key
      if (!askedPersist.current && !workspace.state.usage?.persisted) {
        askedPersist.current = true
        void workspace.actions.requestPersistence()
      }
      actions.clearFinished()
      actions.add([file], { suggestRoles: true })
    },
  }
}
