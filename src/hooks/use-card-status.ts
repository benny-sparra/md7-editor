/** Each Set's standing on the open card (`setsOnCard`), worked out again as either side changes. */
import { useEffect, useMemo, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { setsOnCard, type SetOnCard } from '@/lib/sets/drift'
import type { SetId, SetRecord } from '@/lib/sets/types'

import type { CardState } from './use-card'

const NONE: ReadonlyMap<SetId, SetOnCard> = new Map()

/** `current` is the active Set with its unsaved edits, used in place of its saved record. */
export function useCardStatus(
  card: CardState,
  sets: readonly SetRecord[],
  current: SetRecord | null,
): ReadonlyMap<SetId, SetOnCard> {
  const device = useDevice()
  const { status, cardSets, manifestText, entries, label, matchedSetId, activeSet } = card
  // A card that doesn't list its sets may still be playing one this browser applied to it.
  const playing = activeSet.id ?? (manifestText === null ? null : matchedSetId)
  const records = useMemo(
    () => sets.map((set) => (set.id === current?.id ? current : set)),
    [sets, current],
  )
  const [found, setFound] = useState(NONE)
  const open = status === 'ready' && label !== null

  useEffect(() => {
    if (!open || label === null) return
    let live = true
    const copy = { playing, cardSets, manifestText, entries, label }
    void setsOnCard(records, copy, async (id) => (await device.library.get(id))?.md7.bytes).then(
      (result) => live && setFound(result),
      () => live && setFound(NONE),
    )
    return () => {
      live = false
    }
  }, [device, open, label, playing, cardSets, manifestText, entries, records])

  return open ? found : NONE
}
