/**
 * The user's own patches: voices copied from the sound library, to play, edit, tag, rename and
 * remove. A change shows at once, before it's stored, as a knob being turned can't wait.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { clampDx7, dx7ToHex, type Dx7Voice } from '@/lib/patches/dx7'
import { normaliseTags } from '@/lib/workspace/samples-shared'
import { countTags, knownTag, removeTag, type TagCount } from '@/lib/workspace/tags'
import type { MyPatch } from '@/lib/workspace/types'

export type CopyResult = { ok: true; name: string } | { ok: false; code: DeviceErrorCode }

export interface MyPatches {
  /** Oldest first. */
  patches: readonly MyPatch[]
  /** Every tag on these patches, for the tag picker to suggest. */
  tags: readonly TagCount[]
  error: DeviceErrorCode | null
  /** The patch as it is now, even before React has rendered a change. */
  get: (id: string) => MyPatch | undefined
  /** Keeps a copy of `voice`, numbering its name if another patch already has it. */
  copy: (name: string, voice: Dx7Voice) => Promise<CopyResult>
  /** Saves the user's version of a patch; null, or the voice as copied, forgets it. */
  edit: (id: string, voice: Dx7Voice | null) => Promise<boolean>
  toggleFavourite: (id: string) => Promise<boolean>
  setTags: (id: string, tags: readonly string[]) => Promise<boolean>
  /** Puts each tag in `given` on the patch or takes it off; resolves to 1 if that changed it. */
  tag: (id: string, given: string, on: boolean) => Promise<number>
  /** A blank name changes nothing. */
  rename: (id: string, name: string) => Promise<boolean>
  remove: (id: string) => Promise<boolean>
}

/** `name`, or `name 2`, `name 3`… if it's taken. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  let free = name
  for (let n = 2; taken.has(free); n++) free = `${name} ${n}`
  return free
}

export function useMyPatches(): MyPatches {
  const { myPatches: store } = useDevice()
  const [byId, setById] = useState<ReadonlyMap<string, MyPatch>>(new Map())
  const [error, setError] = useState<DeviceErrorCode | null>(null)
  // The patches as last shown, for changes made before React has rendered the one before.
  const latest = useRef(byId)

  const show = useCallback((next: ReadonlyMap<string, MyPatch>) => {
    latest.current = next
    setById(next)
  }, [])

  useEffect(() => {
    let live = true
    store
      .all()
      .then((all) => {
        if (live) show(new Map([...all.map((p) => [p.id, p] as const), ...latest.current]))
      })
      .catch((failure: unknown) => live && setError(toDeviceErrorCode(failure)))
    return () => {
      live = false
    }
  }, [store, show])

  const get = useCallback((id: string) => latest.current.get(id), [])

  const change = useCallback(
    async (id: string, edit: (current: MyPatch) => MyPatch) => {
      const current = latest.current.get(id)
      if (!current) return false
      const next = edit(current)
      setError(null)
      show(new Map(latest.current).set(id, next))
      try {
        await store.put(next)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      return true
    },
    [store, show],
  )

  const copy = useCallback(
    async (name: string, voice: Dx7Voice): Promise<CopyResult> => {
      const taken = new Set([...latest.current.values()].map((p) => p.name))
      const patch: MyPatch = {
        id: crypto.randomUUID(),
        name: freeName(name, taken),
        synth: 'dx7',
        original: dx7ToHex(clampDx7(voice)),
        favourite: false,
        tags: [],
        addedAt: Date.now(),
      }
      try {
        await store.put(patch)
      } catch (failure) {
        return { ok: false, code: toDeviceErrorCode(failure) }
      }
      show(new Map(latest.current).set(patch.id, patch))
      return { ok: true, name: patch.name }
    },
    [store, show],
  )

  const edit = useCallback(
    (id: string, voice: Dx7Voice | null) =>
      change(id, ({ edit: _old, ...patch }) => {
        const hex = voice && dx7ToHex(voice)
        return hex && hex !== patch.original ? { ...patch, edit: hex } : patch
      }),
    [change],
  )
  const toggleFavourite = useCallback(
    (id: string) => change(id, (patch) => ({ ...patch, favourite: !patch.favourite })),
    [change],
  )
  const setTags = useCallback(
    (id: string, tags: readonly string[]) =>
      change(id, (patch) => ({ ...patch, tags: normaliseTags(tags) })),
    [change],
  )
  const tag = useCallback(
    async (id: string, given: string, on: boolean) => {
      const current = latest.current.get(id)?.tags ?? []
      const known = countTags([...latest.current.values()])
      const names = normaliseTags([given]).map((typed) => knownTag(known, typed) ?? typed)
      const next = on
        ? normaliseTags([...current, ...names])
        : names.reduce((left, name) => removeTag(left, name), [...current])
      if (next.length === current.length) return 0
      return (await setTags(id, next)) ? 1 : 0
    },
    [setTags],
  )
  const rename = useCallback(
    async (id: string, name: string) => {
      const trimmed = name.trim()
      return trimmed ? change(id, (patch) => ({ ...patch, name: trimmed })) : false
    },
    [change],
  )
  const remove = useCallback(
    async (id: string) => {
      setError(null)
      try {
        await store.remove(id)
      } catch (failure) {
        setError(toDeviceErrorCode(failure))
        return false
      }
      const next = new Map(latest.current)
      next.delete(id)
      show(next)
      return true
    },
    [store, show],
  )

  const patches = useMemo(() => [...byId.values()].sort((a, b) => a.addedAt - b.addedAt), [byId])
  const tags = useMemo(() => countTags(patches), [patches])

  return useMemo(
    () => ({
      patches,
      tags,
      error,
      get,
      copy,
      edit,
      toggleFavourite,
      setTags,
      tag,
      rename,
      remove,
    }),
    [patches, tags, error, get, copy, edit, toggleFavourite, setTags, tag, rename, remove],
  )
}
