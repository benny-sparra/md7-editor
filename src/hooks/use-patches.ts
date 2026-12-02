/** The factory patch browser (docs/v1-spec.md §7): search, bank filter, favourites and notes. */
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { FactoryPatch, PatchBank } from '@/lib/patches/factory'
import { discClicksFromZero, searchPatches } from '@/lib/patches/search'
import type { PatchMeta } from '@/lib/workspace/types'

interface PatchRow {
  patch: FactoryPatch
  favourite: boolean
  note: string
  /** M0 clicks from patch 0, the "Disc position". */
  discClicks: number
}

export interface PatchesState {
  query: string
  bank: PatchBank | null
  favouritesOnly: boolean
  results: PatchRow[]
  /** Favourites and notes are still being read. */
  loading: boolean
  error: DeviceErrorCode | null
}

export interface PatchesActions {
  setQuery: (query: string) => void
  setBank: (bank: PatchBank | null) => void
  setFavouritesOnly: (on: boolean) => void
  toggleFavourite: (index: number) => Promise<boolean>
  setNote: (index: number, note: string) => Promise<boolean>
}

export function usePatches(): { state: PatchesState; actions: PatchesActions } {
  const { patchMeta } = useDevice()
  const [query, setQuery] = useState('')
  const [bank, setBank] = useState<PatchBank | null>(null)
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [meta, setMeta] = useState<ReadonlyMap<number, PatchMeta>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<DeviceErrorCode | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const all = await patchMeta.all()
        if (live) setMeta(new Map(all.map((item) => [item.index, item])))
      } catch (failure) {
        if (live) setError(toDeviceErrorCode(failure))
      }
      if (live) setLoading(false)
    })()
    return () => {
      live = false
    }
  }, [patchMeta])

  /** Stores the change, then shows it; a failure leaves the old value showing. */
  const change = useCallback(
    async (index: number, edit: (current: PatchMeta) => PatchMeta) => {
      const next = edit(meta.get(index) ?? { index, favourite: false, note: '' })
      setError(null)
      try {
        await patchMeta.set(next)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      setMeta((current) => new Map(current).set(index, next))
      return true
    },
    [meta, patchMeta],
  )

  const results = useMemo(
    () =>
      searchPatches(query, bank ? { bank } : {}).flatMap((patch): PatchRow[] => {
        const item = meta.get(patch.index)
        const favourite = item?.favourite ?? false
        if (favouritesOnly && !favourite) return []
        return [
          { patch, favourite, note: item?.note ?? '', discClicks: discClicksFromZero(patch.index) },
        ]
      }),
    [query, bank, favouritesOnly, meta],
  )

  const actions = useMemo<PatchesActions>(
    () => ({
      setQuery,
      setBank,
      setFavouritesOnly,
      toggleFavourite: (index) =>
        change(index, (current) => ({ ...current, favourite: !current.favourite })),
      setNote: (index, note) => change(index, (current) => ({ ...current, note })),
    }),
    [change],
  )
  return { state: { query, bank, favouritesOnly, results, loading, error }, actions }
}
