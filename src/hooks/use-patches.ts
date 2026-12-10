/**
 * The factory patch browser (docs/v1-spec.md §7): search, bank filter, favourites and tags, and
 * the user's own versions of the Juno-106 patches.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import type { FactoryPatch, PatchBank } from '@/lib/patches/factory'
import { junoFactoryPatch, junoFromHex, junoToHex, type JunoPatch } from '@/lib/patches/juno'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, searchPatches } from '@/lib/patches/search'
import { normaliseTags } from '@/lib/workspace/samples-shared'
import { countTags, knownTag, removeTag, type TagCount } from '@/lib/workspace/tags'
import type { PatchMeta } from '@/lib/workspace/types'

interface PatchRow {
  patch: FactoryPatch
  favourite: boolean
  tags: readonly string[]
  /** The user's own version of a Juno-106 patch, or null while it's as the factory made it. */
  junoEdit: JunoPatch | null
  /** M0 clicks from patch 0, the "Disc position". */
  discClicks: number
}

export interface PatchesState {
  query: string
  bank: PatchBank | null
  favouritesOnly: boolean
  /** The patches that pass the search and favourites filter in the chosen bank. */
  results: PatchRow[]
  /**
   * How many patches pass the search and favourites filter in each bank, whatever is chosen: what
   * choosing it would show.
   */
  counts: Readonly<Record<PatchBank, number>>
  /** Every tag on a factory patch, with how many carry it: what the tag picker suggests. */
  tags: readonly TagCount[]
  /** Favourites and tags are still being read. */
  loading: boolean
  error: DeviceErrorCode | null
}

export interface PatchesActions {
  /** Starting a search (from an empty query) looks in every bank, so it drops the bank. */
  setQuery: (query: string) => void
  setBank: (bank: PatchBank | null) => void
  setFavouritesOnly: (on: boolean) => void
  toggleFavourite: (index: number) => Promise<boolean>
  setTags: (index: number, tags: readonly string[]) => Promise<boolean>
  /**
   * Puts each tag in `given` (comma-separated) on the patch or takes it off, spelt as another
   * patch already spells it; resolves to 1 if that changed the patch, else 0.
   */
  tag: (index: number, given: string, on: boolean) => Promise<number>
  /**
   * Saves `patch` as the user's version of Juno-106 patch `index`; null, or the factory's own
   * settings, forgets it. It shows at once, before it's stored; resolves whether it was.
   */
  editJuno: (index: number, patch: JunoPatch | null) => Promise<boolean>
}

const NO_TAGS: readonly string[] = []

export function usePatches(): { state: PatchesState; actions: PatchesActions } {
  const { patchMeta } = useDevice()
  const [query, setQueryState] = useState('')
  const [bank, setBank] = useState<PatchBank | null>(null)
  const [favouritesOnly, setFavouritesOnly] = useState(false)
  const [meta, setMeta] = useState<ReadonlyMap<number, PatchMeta>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  // The metadata as last shown, for changes made before React has rendered the one before.
  const latest = useRef(meta)

  const show = useCallback((next: PatchMeta) => {
    latest.current = new Map(latest.current).set(next.index, next)
    setMeta(latest.current)
  }, [])

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const all = await patchMeta.all()
        if (live) {
          latest.current = new Map(all.map((item) => [item.index, item]))
          setMeta(latest.current)
        }
      } catch (failure) {
        if (live) setError(toDeviceErrorCode(failure))
      }
      if (live) setLoading(false)
    })()
    return () => {
      live = false
    }
  }, [patchMeta])

  const metaOf = useCallback(
    (index: number): PatchMeta =>
      latest.current.get(index) ?? { index, favourite: false, tags: [] },
    [],
  )

  /** Stores the change, then shows it; a failure leaves the old value showing. */
  const change = useCallback(
    async (index: number, edit: (current: PatchMeta) => PatchMeta) => {
      const next = edit(metaOf(index))
      setError(null)
      try {
        await patchMeta.set(next)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      // Over whatever is showing now, so a Juno edit made while this was stored isn't undone.
      show({ ...next, juno: metaOf(index).juno })
      return true
    },
    [metaOf, show, patchMeta],
  )

  const editJuno = useCallback(
    async (index: number, patch: JunoPatch | null) => {
      const hex = patch && junoToHex(patch)
      const own = hex && hex !== junoToHex(junoFactoryPatch(index)) ? hex : undefined
      const next = { ...metaOf(index), juno: own }
      setError(null)
      // Shown before it's stored: a knob being turned can't wait.
      show(next)
      try {
        await patchMeta.set(next)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      return true
    },
    [metaOf, show, patchMeta],
  )

  // Every bank's matches, then the chosen bank's.
  const matches = useMemo(
    () =>
      searchPatches(query, {
        tagsOf: (index) => meta.get(index)?.tags ?? NO_TAGS,
      }).flatMap((patch): PatchRow[] => {
        const item = meta.get(patch.index)
        const favourite = item?.favourite ?? false
        if (favouritesOnly && !favourite) return []
        const tags = item?.tags ?? NO_TAGS
        const junoEdit = item?.juno ? junoFromHex(item.juno) : null
        const discClicks = discClicksFromZero(patch.index)
        return [{ patch, favourite, tags, junoEdit, discClicks }]
      }),
    [query, favouritesOnly, meta],
  )
  const results = useMemo(
    () => (bank ? matches.filter((row) => row.patch.bank === bank) : matches),
    [matches, bank],
  )
  const counts = useMemo(() => {
    const found = Object.fromEntries(
      Object.keys(PATCH_BANK_LABEL_KEYS).map((key) => [key, 0]),
    ) as Record<PatchBank, number>
    for (const row of matches) found[row.patch.bank] += 1
    return found
  }, [matches])

  const tags = useMemo(() => countTags([...meta.values()]), [meta])

  const setQuery = useCallback(
    (next: string) => {
      if (query.trim() === '' && next.trim() !== '') setBank(null)
      setQueryState(next)
    },
    [query],
  )

  const actions = useMemo<PatchesActions>(
    () => ({
      setQuery,
      setBank,
      setFavouritesOnly,
      editJuno,
      toggleFavourite: (index) =>
        change(index, (current) => ({ ...current, favourite: !current.favourite })),
      setTags: (index, given) =>
        change(index, (current) => ({ ...current, tags: normaliseTags(given) })),
      tag: async (index, given, on) => {
        const names = normaliseTags([given]).map((typed) => knownTag(tags, typed) ?? typed)
        const current = meta.get(index)?.tags ?? NO_TAGS
        const next = on
          ? normaliseTags([...current, ...names])
          : names.reduce((left, name) => removeTag(left, name), [...current])
        if (next.length === current.length) return 0
        return (await change(index, (item) => ({ ...item, tags: next }))) ? 1 : 0
      },
    }),
    [setQuery, change, editJuno, meta, tags],
  )
  return {
    state: { query, bank, favouritesOnly, results, counts, tags, loading, error },
    actions,
  }
}
