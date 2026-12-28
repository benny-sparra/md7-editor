/**
 * Puts Library samples into free slots and onto consecutive kit keys (docs/plan/loop-slicing.md
 * §6.4), as Set edits, so they share its autosave and validation and Apply copies the files. All of
 * them are one step to undo.
 */
import { useCallback } from 'react'

import { planKitPlacement, setKitKey, type PlaceIssueCode } from '@/lib/card/model'
import type { SlotNumber } from '@/lib/card/types'
import type { SetController } from './use-set'
import type { SlotsActions } from './use-slots'

interface Placement {
  sampleId: string
  slot: SlotNumber
  /** 0 = C4 … 12 = C5. */
  key: number
}

export interface PlaceResult {
  placed: Placement[]
  /** False when a sample couldn't be put in its slot; the slots' error says why. The ones before
   * it stay placed. */
  complete: boolean
}

export interface PlaceOptions {
  /** The key the first sample goes on; 0 (C4) by default. */
  firstKey?: number
  /** The card folder for the samples' files; `samples` by default. */
  folder?: string
}

/**
 * Returns `place(sampleIds, options)`: each sample in turn into the lowest free slot and onto the
 * next key from `firstKey`, replacing what the key played. Checks first that there are enough of
 * both, and places nothing if not.
 */
export function usePlaceOnKit(
  set: SetController,
  slotActions: SlotsActions,
): (sampleIds: readonly string[], options?: PlaceOptions) => Promise<PlaceResult | PlaceIssueCode> {
  const { info } = set.state
  const { asOneStep, edit } = set.actions
  const { assignSample } = slotActions

  return useCallback(
    async (sampleIds, { firstKey = 0, folder } = {}) => {
      const plan = planKitPlacement(info, sampleIds.length, firstKey)
      if (typeof plan === 'string') return plan
      const placed: Placement[] = []
      return asOneStep(async () => {
        for (const [index, sampleId] of sampleIds.entries()) {
          const slot = plan.slots[index]
          const key = plan.keys[index]
          if (!(await assignSample(slot, sampleId, folder))) return { placed, complete: false }
          edit((current) => setKitKey(current, key, slot))
          placed.push({ sampleId, slot, key })
        }
        return { placed, complete: true }
      })
    },
    [asOneStep, assignSample, edit, info],
  )
}
