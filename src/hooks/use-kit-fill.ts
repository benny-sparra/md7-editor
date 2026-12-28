/**
 * Building a kit from roles (docs/plan/tagging.md §7): fill the 13 keys from a template and a
 * source of tagged Library samples, or swap one key for the next sample of its role. Everything is
 * a Set edit, so it autosaves and validates, and each fill or swap is one step to undo.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { ownValue } from '@/lib/own-value'
import { sliceFolder } from '@/lib/device/card-file-name'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { nextSwap } from '@/lib/card/kit-templates'
import { planFreeSlots, setKitKey, type PlaceIssueCode } from '@/lib/card/model'
import { KIT_EMPTY, type LoadInfo, type SlotNumber } from '@/lib/card/types'
import type { LibrarySample, SampleRole } from '@/lib/workspace/types'

import type { SetController } from './use-set'
import { loadSoundFeatures, orderBySound } from './use-sound-features'
import type { SlotsActions } from './use-slots'

/** Where a fill or swap takes samples from: those with every tag in `tags` and none in `notTags`. */
export interface FillSource {
  tags: readonly string[]
  notTags: readonly string[]
}

/** Why a key can't be swapped. */
type SwapIssueCode =
  /** The key's sample has no role to swap within. */
  | 'kit.swap-no-role'
  /** The source has no other sample of that role. */
  | 'kit.swap-no-other'

interface FillResult {
  /** The keys that were given a sample. */
  filled: number[]
  /** False when a sample couldn't be put in its slot; the slots' error says why. */
  complete: boolean
}

export interface KitFill {
  /** Every Library sample, in natural order, for a fill to choose its source from. */
  candidates: () => Promise<LibrarySample[] | { error: DeviceErrorCode }>
  /**
   * Puts each pick on its key (null leaves a key as it was). A sample the Set already holds keeps
   * its slot; the others take the lowest free slots, in a card folder named after `tags[0]`. Checks
   * first that there are enough free slots, and places nothing if not.
   */
  apply: (
    picks: readonly (string | null)[],
    tags: readonly string[],
  ) => Promise<FillResult | PlaceIssueCode>
  /** The role of the sample on `key`, if it has one, for "Swap for another kick". */
  roleOf: (key: number) => SampleRole | undefined
  /**
   * Puts the next sample of the key's role from the source on `key` (`nextSwap`), the
   * closest-sounding first (tagging.md §5.1): closest to the sample the key had before the first
   * of a run of swaps, so swapping again steps further away rather than back and forth. A slot only
   * this key plays is reused; otherwise a free slot is taken. Null when the sample couldn't be put
   * in its slot: the slots' error says why.
   */
  swap: (
    key: number,
    source: FillSource,
  ) => Promise<LibrarySample | SwapIssueCode | PlaceIssueCode | { error: DeviceErrorCode } | null>
}

/** The slot already holding a card file bound to `sampleId`, if any. */
function slotHolding(
  info: LoadInfo,
  files: Readonly<Record<string, string>>,
  sampleId: string,
): SlotNumber | undefined {
  return info.slots.find((record) => files[record.file.toLowerCase()] === sampleId)?.slot
}

export function useKitFill(set: SetController, slotActions: SlotsActions): KitFill {
  const { library } = useDevice()
  const { info, files, paths } = set.state
  // Each Library sample's role, read again whenever the Set's files change, so a role given on the
  // Samples screen shows here and a fill's new samples are known.
  const [roles, setRoles] = useState<ReadonlyMap<string, SampleRole>>(new Map())
  useEffect(() => {
    let live = true
    library
      .list()
      .then((all) => {
        if (!live) return
        setRoles(new Map(all.flatMap((sample) => (sample.role ? [[sample.id, sample.role]] : []))))
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [library, files])
  const { asOneStep, edit } = set.actions
  const { assignSample } = slotActions
  // Per key, the sample a run of swaps started from and the one it last put there.
  const runs = useRef(new Map<number, { from: string; last: string }>())

  const candidates = useCallback<KitFill['candidates']>(async () => {
    try {
      return await library.list()
    } catch (failure) {
      return { error: toDeviceErrorCode(failure) }
    }
  }, [library])

  const apply = useCallback<KitFill['apply']>(
    async (picks, tags) => {
      const placing = picks.flatMap((id, key) => (id === null ? [] : [{ id, key }]))
      const fresh = placing.filter(({ id }) => slotHolding(info, files, id) === undefined)
      const free = planFreeSlots(info, fresh.length)
      if (typeof free === 'string') return free
      const folder =
        tags[0] !== undefined && fresh.length > 0
          ? sliceFolder(tags[0], paths, fresh.length)
          : undefined
      const filled: number[] = []
      let next = 0
      return asOneStep(async () => {
        for (const { id, key } of placing) {
          let slot = slotHolding(info, files, id)
          if (slot === undefined) {
            slot = free[next++]
            if (!(await assignSample(slot, id, folder))) return { filled, complete: false }
          }
          const chosen = slot
          edit((current) => setKitKey(current, key, chosen))
          filled.push(key)
        }
        return { filled, complete: true }
      })
    },
    [asOneStep, assignSample, edit, files, info, paths],
  )

  const sampleOn = useCallback(
    (key: number) => {
      const slot = info.kit[key]
      if (slot === undefined || slot === KIT_EMPTY) return undefined
      const record = info.slots.find((each) => each.slot === slot)
      const id = record ? ownValue(files, record.file.toLowerCase()) : undefined
      if (!record || id === undefined) return undefined
      return { slot: record.slot, id, role: roles.get(id) }
    },
    [files, info, roles],
  )

  const roleOf = useCallback((key: number) => sampleOn(key)?.role, [sampleOn])

  const swap = useCallback<KitFill['swap']>(
    async (key, { tags, notTags }) => {
      const current = sampleOn(key)
      const role = current?.role
      if (!current || !role) return 'kit.swap-no-role'
      let others: LibrarySample[]
      try {
        others = await library.list({ tags: [...tags], notTags: [...notTags], role })
      } catch (failure) {
        return { error: toDeviceErrorCode(failure) }
      }
      const run = runs.current.get(key)
      const from = run?.last === current.id ? run.from : current.id
      const anchor =
        others.find((sample) => sample.id === from) ??
        (await library.get(from).catch(() => undefined))
      const features = await loadSoundFeatures(library, anchor ? [anchor, ...others] : others)
      const order = orderBySound(
        from,
        others.map((sample) => sample.id),
        features,
      )
      const nextId = nextSwap(order, current.id)
      const next = others.find((sample) => sample.id === nextId)
      if (!next) return 'kit.swap-no-other'
      runs.current.set(key, { from, last: next.id })

      const held = slotHolding(info, files, next.id)
      if (held !== undefined) {
        edit((now) => setKitKey(now, key, held))
        return next
      }
      const folder = tags[0] !== undefined ? sliceFolder(tags[0], paths, 1) : undefined
      // A slot no other key plays can take the new sample in place, so swapping uses no slots up.
      const onlyHere = info.kit.filter((slot) => slot === current.slot).length === 1
      if (onlyHere) {
        return (await assignSample(current.slot, next.id, folder)) ? next : null
      }
      const free = planFreeSlots(info, 1)
      if (typeof free === 'string') return free
      const [slot] = free
      return asOneStep(async () => {
        if (!(await assignSample(slot, next.id, folder))) return null
        edit((now) => setKitKey(now, key, slot))
        return next
      })
    },
    [asOneStep, assignSample, edit, files, info, library, paths, sampleOn],
  )

  return { candidates, apply, roleOf, swap }
}
