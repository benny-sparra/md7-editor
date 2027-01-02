/**
 * The factory patch browser (docs/v1-spec.md §7): search, bank filter, favourites and tags, and
 * the user's own names and versions of the Juno-106 and DX7 patches.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { dx7FactoryVoice, dx7FromHex, dx7ToHex, type Dx7Voice } from '@/lib/patches/dx7'
import type { PatchVersionChange } from '@/lib/patches/card-patches'
import { FACTORY_PATCHES, type FactoryPatch, type PatchBank } from '@/lib/patches/factory'
import { junoFactoryPatch, junoFromHex, junoToHex, type JunoPatch } from '@/lib/patches/juno'
import { tidyPatchName } from '@/lib/patches/name'
import { PATCH_BANK_LABEL_KEYS, discClicksFromZero, searchPatches } from '@/lib/patches/search'
import { factoryPatchWire, type PatchEdits } from '@/lib/patches/wire'
import { normaliseTags } from '@/lib/workspace/samples-shared'
import { countTags, knownTag, removeTag, type TagCount } from '@/lib/workspace/tags'
import type { PatchMeta } from '@/lib/workspace/types'

interface PatchRow {
  patch: FactoryPatch
  /** The user's own name for it, or the factory's. */
  name: string
  favourite: boolean
  tags: readonly string[]
  /** The user's own version of a Juno-106 patch, or null while it's as the factory made it. */
  junoEdit: JunoPatch | null
  /** The same for a DX7 patch. */
  dx7Edit: Dx7Voice | null
  /** M0 clicks from patch 0, the "Disc position". */
  discClicks: number
}

export interface PatchesState {
  query: string
  bank: PatchBank | null
  favouritesOnly: boolean
  /** The patches that pass the search and favourites filter in the chosen bank. */
  results: PatchRow[]
  /** One patch, whether or not it passes the filters. */
  rowOf: (patch: FactoryPatch) => PatchRow
  /** What patch `index` is called: the user's own name for it, or the factory's. */
  nameOf: (index: number) => string
  /**
   * How many patches pass the search and favourites filter in each bank, whatever is chosen: what
   * choosing it would show.
   */
  counts: Readonly<Record<PatchBank, number>>
  /** Every tag on a factory patch, with how many carry it: what the tag picker suggests. */
  tags: readonly TagCount[]
  /**
   * Each patch that is edited here or that this browser has put on a card, with both versions. A
   * save has something to do where they differ.
   */
  versions: readonly PatchVersionChange[]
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
  /**
   * Puts each tag in `given` (comma-separated) on the patch or takes it off, spelt as another
   * patch already spells it; resolves to 1 if that changed the patch, else 0.
   */
  tag: (index: number, given: string, on: boolean) => Promise<number>
  /**
   * Calls patch `index` `name` in this app; the factory's own name forgets that. It shows at once,
   * before it's stored; resolves whether it was. An empty name changes nothing.
   */
  rename: (index: number, name: string) => Promise<boolean>
  /**
   * Saves `patch` as the user's version of Juno-106 patch `index`; null, or the factory's own
   * settings, forgets it. It shows at once, before it's stored; resolves whether it was.
   */
  editJuno: (index: number, patch: JunoPatch | null) => Promise<boolean>
  /** The same for DX7 patch `index`. */
  editDx7: (index: number, voice: Dx7Voice | null) => Promise<boolean>
  /** Notes that a card now has these versions. */
  markSaved: (versions: readonly PatchVersionChange[]) => Promise<void>
  /** The user's own version of patch `index` as it is now, whether or not the list shows it. */
  edits: (index: number) => PatchEdits
}

const NO_TAGS: readonly string[] = []

/** Each stored record decoded once, so an unchanged patch keeps the same object between renders. */
function decodedOnce<T>(read: (item: PatchMeta) => T | null) {
  const seen = new WeakMap<PatchMeta, T | null>()
  return (item: PatchMeta | undefined): T | null => {
    if (!item) return null
    let value = seen.get(item)
    if (value === undefined) seen.set(item, (value = read(item)))
    return value
  }
}

const junoEditOf = decodedOnce((item) => (item.juno ? junoFromHex(item.juno) : null))
const dx7EditOf = decodedOnce((item) => (item.dx7 ? dx7FromHex(item.dx7) : null))
/** The AMY text of the user's own version. */
const editWireOf = decodedOnce((item) => {
  const own = { juno: junoEditOf(item), dx7: dx7EditOf(item) }
  return own.juno || own.dx7 ? factoryPatchWire(FACTORY_PATCHES[item.index], own) : null
})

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
      // Over whatever is showing now, so an edit made while this was stored isn't undone.
      const { name, juno, dx7, saved } = metaOf(index)
      show({ ...next, name, juno, dx7, saved })
      return true
    },
    [metaOf, show, patchMeta],
  )

  /** Keeps `value` as the user's own in `field`, unless it is what the factory made. */
  const saveEdit = useCallback(
    async (
      index: number,
      field: 'name' | 'juno' | 'dx7',
      value: string | null,
      factory: string,
    ) => {
      const next = { ...metaOf(index), [field]: value && value !== factory ? value : undefined }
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
  const rename = useCallback(
    async (index: number, name: string) => {
      const own = tidyPatchName(name)
      return own !== '' && saveEdit(index, 'name', own, FACTORY_PATCHES[index].name)
    },
    [saveEdit],
  )
  const editJuno = useCallback(
    (index: number, patch: JunoPatch | null) =>
      saveEdit(index, 'juno', patch && junoToHex(patch), junoToHex(junoFactoryPatch(index))),
    [saveEdit],
  )
  const editDx7 = useCallback(
    (index: number, voice: Dx7Voice | null) =>
      saveEdit(index, 'dx7', voice && dx7ToHex(voice), dx7ToHex(dx7FactoryVoice(index))),
    [saveEdit],
  )

  const markSaved = useCallback(
    async (versions: readonly PatchVersionChange[]) => {
      try {
        for (const { index, wire } of versions) {
          const next = { ...metaOf(index), saved: wire ?? undefined }
          show(next)
          await patchMeta.set(next)
        }
      } catch (failure) {
        // The card has them all the same; the next save may ask about them.
        setError(toDeviceErrorCode(failure))
      }
    },
    [metaOf, show, patchMeta],
  )

  const edits = useCallback((index: number): PatchEdits => {
    const item = latest.current.get(index)
    return { juno: junoEditOf(item), dx7: dx7EditOf(item) }
  }, [])

  const nameOf = useCallback(
    (index: number) => meta.get(index)?.name ?? FACTORY_PATCHES[index].name,
    [meta],
  )
  const rowOf = useCallback(
    (patch: FactoryPatch): PatchRow => {
      const item = meta.get(patch.index)
      return {
        patch,
        name: nameOf(patch.index),
        favourite: item?.favourite ?? false,
        tags: item?.tags ?? NO_TAGS,
        junoEdit: junoEditOf(item),
        dx7Edit: dx7EditOf(item),
        discClicks: discClicksFromZero(patch.index),
      }
    },
    [meta, nameOf],
  )

  // Every bank's matches, then the chosen bank's.
  const matches = useMemo(
    () =>
      searchPatches(query, {
        nameOf: (index) => meta.get(index)?.name,
        tagsOf: (index) => meta.get(index)?.tags ?? NO_TAGS,
      })
        .map(rowOf)
        .filter((row) => !favouritesOnly || row.favourite),
    [query, favouritesOnly, meta, rowOf],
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

  const versions = useMemo(
    () =>
      [...meta.values()]
        .map((item) => ({ index: item.index, wire: editWireOf(item), saved: item.saved }))
        .filter(({ wire, saved }) => wire !== null || saved !== undefined)
        .sort((a, b) => a.index - b.index),
    [meta],
  )

  // The same array while the tags stay the same, so editing a patch doesn't redraw every row.
  const lastTags = useRef<readonly TagCount[]>([])
  const tags = useMemo(() => {
    const next = countTags([...meta.values()])
    if (JSON.stringify(next) !== JSON.stringify(lastTags.current)) lastTags.current = next
    return lastTags.current
  }, [meta])

  const setQuery = useCallback(
    (next: string) => {
      if (query.trim() === '' && next.trim() !== '') setBank(null)
      setQueryState(next)
    },
    [query],
  )

  // The rows' actions read what is showing when called, so they keep their identity through
  // edits and the rows needn't render again.
  const toggleFavourite = useCallback(
    (index: number) => change(index, (current) => ({ ...current, favourite: !current.favourite })),
    [change],
  )
  const tag = useCallback(
    async (index: number, given: string, on: boolean) => {
      const known = countTags([...latest.current.values()])
      const names = normaliseTags([given]).map((typed) => knownTag(known, typed) ?? typed)
      const current = metaOf(index).tags
      const next = on
        ? normaliseTags([...current, ...names])
        : names.reduce((left, name) => removeTag(left, name), [...current])
      if (next.length === current.length) return 0
      return (await change(index, (item) => ({ ...item, tags: next }))) ? 1 : 0
    },
    [change, metaOf],
  )

  const actions = useMemo<PatchesActions>(
    () => ({
      setQuery,
      setBank,
      setFavouritesOnly,
      rename,
      editJuno,
      editDx7,
      markSaved,
      edits,
      toggleFavourite,
      tag,
    }),
    [setQuery, rename, editJuno, editDx7, markSaved, edits, toggleFavourite, tag],
  )
  return {
    state: {
      query,
      bank,
      favouritesOnly,
      results,
      rowOf,
      nameOf,
      counts,
      tags,
      versions,
      loading,
      error,
    },
    actions,
  }
}
