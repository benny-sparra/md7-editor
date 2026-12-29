/**
 * The user's Sets (docs/plan/sets-build.md §2): the list, which one is active, and the actions
 * that create, copy, rename, delete and export them. The list follows the device's Set store, so
 * it updates after any save. The active Set's id is remembered in `localStorage`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { emptyLoadInfo } from '@/lib/card/parse'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { exportSetZip } from '@/lib/sets/export-zip'
import { importSetZip, type SetZipSource } from '@/lib/sets/read-set-zip'
import { setNameFromFile, setZipFileName, uniqueSetName } from '@/lib/sets/set-names'
import type { Issue } from '@/lib/card/types'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { saveKeptEdits } from '@/lib/sets/unsaved-edits'

/** Where the active Set's id is kept between visits. */
export const ACTIVE_SET_KEY = 'md7-editor.active-set'

type SetsAction =
  'load' | 'create' | 'duplicate' | 'rename' | 'remove' | 'export' | 'add' | 'import'

/** A zip kept as a new Set: its id and name, and the files that couldn't be added. */
export interface ImportedZip {
  setId: SetId
  name: string
  issues: Issue[]
}

export interface SetsState {
  status: 'loading' | 'ready'
  /** Every Set, most recently updated first. */
  sets: readonly SetRecord[]
  activeId: SetId | null
  /** The active Set as last saved; `useSet` layers edits not saved yet over it. */
  active: SetRecord | null
  error: { action: SetsAction; code: DeviceErrorCode } | null
  /**
   * What stopped edits an earlier page kept from being saved as they were, for `useSet` to report:
   * a newer save (`conflict`), or a failure, after which the next load tries again.
   */
  keptError: { action: 'save' | 'conflict'; code: DeviceErrorCode } | null
}

export interface SetsActions {
  /** Makes `id` the active Set, or none with `null`. */
  select: (id: SetId | null) => void
  /** Makes a new, empty Set and selects it. Resolves its id, or null on failure. */
  create: (name: string) => Promise<SetId | null>
  /** Makes a Set holding the example drum kit, or an empty one if its samples can't be saved. */
  createStarter: (name: string) => Promise<SetId | null>
  /** Copies a Set under a new name and selects the copy. */
  duplicate: (id: SetId, name: string) => Promise<SetId | null>
  rename: (id: SetId, name: string) => Promise<boolean>
  /** Deletes a Set and its versions; the Library keeps its samples. */
  remove: (id: SetId) => Promise<boolean>
  /** Downloads the Set as a zip laid out like a card. */
  exportZip: (id: SetId) => Promise<boolean>
  /** Saves a Set made elsewhere, such as an imported card, and selects it. */
  add: (set: SetRecord) => Promise<boolean>
  /**
   * Keeps a zip laid out like a card as a new Set named after the file (or `fallbackName`), with
   * `(2)`, `(3)`… on a clash, and selects it. Resolves null when the zip is refused.
   */
  importZip: (file: SetZipSource, fallbackName: string) => Promise<ImportedZip | null>
  /** Ids of the Sets that use a Library sample. */
  usedBy: (sampleId: string) => Promise<SetId[]>
  clearError: () => void
}

function readActiveId(): SetId | null {
  try {
    return globalThis.localStorage?.getItem(ACTIVE_SET_KEY) ?? null
  } catch {
    return null
  }
}

/** Keeps the active Set's id for the next load, without telling the Sets already on screen. */
export function writeActiveId(id: SetId | null) {
  try {
    if (id === null) globalThis.localStorage?.removeItem(ACTIVE_SET_KEY)
    else globalThis.localStorage?.setItem(ACTIVE_SET_KEY, id)
  } catch {
    // Without storage the active Set is only forgotten on reload.
  }
}

export function useSets(): { state: SetsState; actions: SetsActions } {
  const device = useDevice()
  const { kind, sets: store, library } = device
  const [status, setStatus] = useState<SetsState['status']>('loading')
  const [sets, setSets] = useState<SetRecord[]>([])
  const [activeId, setActiveId] = useState<SetId | null>(readActiveId)
  const [error, setError] = useState<SetsState['error']>(null)
  const [keptError, setKeptError] = useState<SetsState['keptError']>(null)
  // Saving the edits an earlier page kept: once, though Strict Mode runs effects twice.
  const kept = useRef<{ saving: Promise<void> | null } | null>(null)
  // The latest list, so actions see it without waiting for a render.
  const latest = useRef<SetRecord[]>([])

  const select = useCallback((id: SetId | null) => {
    writeActiveId(id)
    setActiveId(id)
  }, [])

  useEffect(() => {
    let live = true
    // Each change starts a new read; only the newest one is kept.
    let reads = 0
    const saveKept = async () => {
      // Those are for the real Sets; the emulator has its own.
      if (kind !== 'real') return
      const { conflict, failure } = await saveKeptEdits(store)
      if (conflict) setKeptError({ action: 'conflict', code: 'workspace.conflict' })
      else if (failure) setKeptError({ action: 'save', code: toDeviceErrorCode(failure) })
    }
    const reload = async () => {
      const read = ++reads
      try {
        // First, so that the Sets are never shown, or edited, without them.
        kept.current ??= { saving: saveKept() }
        if (kept.current.saving) await kept.current.saving
        kept.current.saving = null
        const list = await store.list()
        if (!live || read !== reads) return
        latest.current = list
        setSets(list)
        setStatus('ready')
      } catch (failure) {
        if (!live || read !== reads) return
        setStatus('ready')
        setError({ action: 'load', code: toDeviceErrorCode(failure) })
      }
    }
    void reload()
    const stop = store.subscribe(() => void reload())
    return () => {
      live = false
      stop()
    }
  }, [kind, store])

  // A remembered Set that no longer exists gives way to the most recently updated one.
  useEffect(() => {
    if (status !== 'ready') return
    // `latest` also holds a Set just saved here, before the store's list catches up.
    if (activeId !== null && latest.current.some((set) => set.id === activeId)) return
    const next = latest.current[0]?.id ?? null
    if (next !== activeId) select(next)
  }, [status, sets, activeId, select])

  /** Saves a new Set; the first Set asks the browser to keep the workspace (sets-build.md §2). */
  const save = useCallback(
    async (set: SetRecord, action: SetsAction) => {
      setError(null)
      const first = latest.current.length === 0
      try {
        await store.put(set)
      } catch (failure) {
        setError({ action, code: toDeviceErrorCode(failure) })
        return false
      }
      latest.current = [set, ...latest.current.filter((item) => item.id !== set.id)]
      if (first) void library.requestPersistence().catch(() => false)
      select(set.id)
      return true
    },
    [library, select, store],
  )

  const create = useCallback(
    async (name: string, content?: Pick<SetRecord, 'info' | 'files'>) => {
      const now = Date.now()
      const set: SetRecord = {
        id: crypto.randomUUID(),
        name,
        createdAt: now,
        updatedAt: now,
        info: emptyLoadInfo(),
        files: {},
        ...content,
        origin: { kind: 'new' },
      }
      return (await save(set, 'create')) ? set.id : null
    },
    [save],
  )

  // The starter's samples load slowly, and the screen may be gone by the time they have.
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const createStarter = useCallback(
    async (name: string) => {
      let content: Pick<SetRecord, 'info' | 'files'> | undefined
      try {
        const { starterContent } = await import('@/lib/sets/starter-set')
        content = await starterContent(library)
      } catch {
        // The examples are a nicety: without them the visit still starts with a Set.
      }
      if (!mounted.current) return null
      return create(name, content)
    },
    [create, library],
  )

  const duplicate = useCallback(
    async (id: SetId, name: string) => {
      setError(null)
      let source: SetRecord | undefined
      try {
        source = await store.get(id)
      } catch (failure) {
        setError({ action: 'duplicate', code: toDeviceErrorCode(failure) })
        return null
      }
      if (!source) {
        setError({ action: 'duplicate', code: 'workspace.not-found' })
        return null
      }
      const now = Date.now()
      const copy: SetRecord = {
        id: crypto.randomUUID(),
        name,
        createdAt: now,
        updatedAt: now,
        info: structuredClone(source.info),
        files: { ...source.files },
        origin: { kind: 'copy', setId: id },
      }
      return (await save(copy, 'duplicate')) ? copy.id : null
    },
    [save, store],
  )

  const rename = useCallback(
    async (id: SetId, name: string) => {
      setError(null)
      try {
        const set = await store.get(id)
        if (!set) {
          setError({ action: 'rename', code: 'workspace.not-found' })
          return false
        }
        await store.put({ ...set, name, updatedAt: Date.now() })
        return true
      } catch (failure) {
        setError({ action: 'rename', code: toDeviceErrorCode(failure) })
        return false
      }
    },
    [store],
  )

  const remove = useCallback(
    async (id: SetId) => {
      setError(null)
      try {
        await store.remove(id)
      } catch (failure) {
        setError({ action: 'remove', code: toDeviceErrorCode(failure) })
        return false
      }
      latest.current = latest.current.filter((set) => set.id !== id)
      return true
    },
    [store],
  )

  const exportZip = useCallback(
    async (id: SetId) => {
      setError(null)
      try {
        const set = await store.get(id)
        if (!set) {
          setError({ action: 'export', code: 'workspace.not-found' })
          return false
        }
        const bytes = await exportSetZip(set, library)
        device.download(bytes, setZipFileName(set.name), 'application/zip')
        return true
      } catch (failure) {
        setError({ action: 'export', code: toDeviceErrorCode(failure) })
        return false
      }
    },
    [device, library, store],
  )

  const add = useCallback((set: SetRecord) => save(set, 'add'), [save])

  const importZip = useCallback(
    async (file: SetZipSource, fallbackName: string) => {
      setError(null)
      const name = uniqueSetName(
        setNameFromFile(file.name) || fallbackName,
        latest.current.map((set) => set.name),
      )
      let imported: Awaited<ReturnType<typeof importSetZip>>
      try {
        imported = await importSetZip(file, library, { name })
      } catch (failure) {
        setError({ action: 'import', code: toDeviceErrorCode(failure) })
        return null
      }
      if (!(await save(imported.set, 'import'))) return null
      return { setId: imported.set.id, name, issues: imported.issues }
    },
    [library, save],
  )

  const usedBy = useCallback((sampleId: string) => store.usedBy(sampleId), [store])

  const clearError = useCallback(() => setError(null), [])

  const active = useMemo(() => sets.find((set) => set.id === activeId) ?? null, [sets, activeId])
  const actions = useMemo<SetsActions>(
    () => ({
      select,
      create,
      createStarter,
      duplicate,
      rename,
      remove,
      exportZip,
      add,
      importZip,
      usedBy,
      clearError,
    }),
    [
      select,
      create,
      createStarter,
      duplicate,
      rename,
      remove,
      exportZip,
      add,
      importZip,
      usedBy,
      clearError,
    ],
  )
  return { state: { status, sets, activeId, active, error, keptError }, actions }
}

export type SetsController = ReturnType<typeof useSets>
