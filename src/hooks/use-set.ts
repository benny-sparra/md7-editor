/**
 * The active Set (docs/plan/sets-build.md §2): its manifest and the Library sample behind each
 * file, validated as if it were on a card, with edits saved automatically and versions for undo.
 *
 * Edits go into a pending copy layered over the stored Set and are saved after a short pause, when
 * another Set is selected, when the page is hidden for good (`pagehide`) and on unmount.
 *
 * If the stored Set changed after the edits were begun (another tab saved it), they don't replace
 * it: they are kept as a version and reported as a `conflict`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ownValue } from '@/lib/own-value'
import { parentPath, type CardEntry } from '@/lib/card/card-store'
import { emptyLoadInfo, utf8Length } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import type { Issue, LoadInfo } from '@/lib/card/types'
import { validate } from '@/lib/card/validate'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { manifestPaths } from '@/lib/sets/plan-apply'
import type { SetId, SetRecord, SetStore, SetVersion } from '@/lib/sets/types'
import type { WavInfo } from '@/lib/wav/types'
import { WorkspaceError } from '@/lib/workspace/errors'
import type { LibrarySample } from '@/lib/workspace/types'
import type { SetsController } from './use-sets'

/** How long after the last edit the Set is saved. */
const SET_SAVE_DELAY_MS = 600

/** Reads a card path's audio, wherever it lives: the Library for a Set, the card for a card. */
export interface AudioSource {
  read(path: string): Promise<Uint8Array>
}

type SetAction = 'save' | 'conflict' | 'versions' | 'samples' | 'restore'

export interface SetState {
  /**
   * `none` when no Set is active; `loading` until the Library samples it uses have first been
   * read.
   */
  status: 'none' | 'loading' | 'ready'
  id: SetId | null
  /** The active Set with any edits not saved yet. */
  record: SetRecord | null
  info: LoadInfo
  /** Library sample id by lower-cased card path. */
  files: Readonly<Record<string, string>>
  /** The card paths the manifest uses, as it spells them, one per file. */
  paths: readonly string[]
  /** The Library samples the Set uses, by id; `null` for one the Library no longer has. */
  samples: ReadonlyMap<string, LibrarySample | null>
  /**
   * The MD-7 copy's header for each card path, keyed lower-cased: `undefined` until read, `null`
   * when the path has no Library sample behind it.
   */
  wav: ReadonlyMap<string, WavInfo | null>
  /** The Set as the card listing it will give, for `validate()`. */
  entries: readonly CardEntry[]
  /** `validate()` of the Set as it would land on a card. */
  issues: readonly Issue[]
  /** Saved versions, newest first; the first is the Set as last saved. */
  versions: readonly SetVersion[]
  /** There are edits not saved yet. */
  dirty: boolean
  saving: boolean
  /** Reads a card path's audio from the Library sample the Set binds it to. */
  source: AudioSource
  error: { action: SetAction; code: DeviceErrorCode } | null
}

export interface SetActions {
  /** Applies one of the `model.ts` edits. Throws its `RangeError` for bad arguments. */
  edit: (change: (info: LoadInfo) => LoadInfo) => void
  /**
   * Says which Library sample a card path holds. Bindings for paths the manifest doesn't use are
   * dropped when the Set is saved, so bind a path in the same turn as the edit that uses it.
   */
  bindSample: (path: string, sampleId: string) => void
  /** Puts a saved version back, and saves it straight away. */
  restore: (version: SetVersion) => Promise<boolean>
  /** Saves edits now. Resolves false if saving failed. */
  flush: () => Promise<boolean>
  clearError: () => void
}

interface Pending {
  id: SetId
  info: LoadInfo
  files: Record<string, string>
  /** `content()` of the Set the edits were begun on. */
  from: string
  /** Saved to the store, but the stored Set the hook has may not show it yet. */
  saved: boolean
  /** `updatedAt` it was saved with. */
  updatedAt?: number
}

const content = (info: LoadInfo, files: Readonly<Record<string, string>>) =>
  JSON.stringify([
    serialiseLoadInfo(info),
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ])

const isConflict = (failure: unknown) =>
  failure instanceof WorkspaceError && failure.code === 'conflict'

/** Puts `theirs` back on top of the just saved `mine`, which stays in the versions. */
async function keepNewer(store: SetStore, mine: SetRecord, theirs: SetRecord) {
  const written = await store.get(mine.id)
  // Written again since: that write stands, and both of these are in the versions.
  if (!written || content(written.info, written.files) !== content(mine.info, mine.files)) return
  const updatedAt = written.updatedAt + 1
  try {
    await store.put({ ...written, info: theirs.info, files: theirs.files, updatedAt })
  } catch (failure) {
    if (!isConflict(failure)) throw failure
  }
}

/** `files` without paths the manifest no longer uses. */
function usedFiles(info: LoadInfo, files: Readonly<Record<string, string>>) {
  const used = new Map<string, string>()
  for (const path of manifestPaths(info)) {
    const key = path.toLowerCase()
    const id = ownValue(files, key)
    if (id !== undefined) used.set(key, id)
  }
  return Object.fromEntries(used)
}

export function useSet(
  sets: SetsController,
  options: { saveDelayMs?: number } = {},
): { state: SetState; actions: SetActions } {
  const { saveDelayMs = SET_SAVE_DELAY_MS } = options
  const { sets: store, library } = useDevice()
  const base = sets.state.active
  const activeId = sets.state.activeId
  const [pending, setPendingState] = useState<Pending | null>(null)
  const pendingRef = useRef<Pending | null>(null)
  const baseRef = useRef(base)
  baseRef.current = base
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<SetState['error']>(null)
  const [versions, setVersions] = useState<SetVersion[]>([])
  const [samples, setSamples] = useState<ReadonlyMap<string, LibrarySample | null>>(new Map())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The save in flight, so a flush waits for it rather than saving the same edits twice.
  const inFlight = useRef<Promise<boolean> | null>(null)

  const setPending = useCallback((next: Pending | null) => {
    pendingRef.current = next
    setPendingState(next)
  }, [])

  /** The active Set's manifest and files as they stand, edits included. */
  const current = useCallback(() => {
    const stored = baseRef.current
    const edits = pendingRef.current
    if (edits && stored && edits.id === stored.id) return edits
    return stored && { id: stored.id, info: stored.info, files: stored.files }
  }, [])

  const save = useCallback(async (): Promise<boolean> => {
    const edits = pendingRef.current
    if (!edits || edits.saved) return true
    setSaving(true)
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          const stored = await store.get(edits.id)
          // The Set was deleted: its edits have nowhere to go.
          if (!stored) {
            if (pendingRef.current === edits) setPending(null)
            return false
          }
          const files = usedFiles(edits.info, edits.files)
          const saved = content(edits.info, files)
          const theirs = content(stored.info, stored.files)
          const outdated = theirs !== edits.from && theirs !== saved
          const updatedAt = Math.max(Date.now(), stored.updatedAt + 1)
          // Built on the stored Set, so a rename or an apply recorded meanwhile is kept. The store
          // refuses it if the Set is written between the read above and this.
          const mine = { ...stored, info: edits.info, files, updatedAt }
          await store.put(mine)
          if (outdated) {
            await keepNewer(store, mine, stored)
            if (pendingRef.current === edits) setPending(null)
            setError({ action: 'conflict', code: 'workspace.conflict' })
            return false
          }
          const later = pendingRef.current
          if (later === edits) {
            setPending({ ...edits, files, saved: true, updatedAt })
          } else if (later?.id === edits.id && later.from === edits.from) {
            // Edited during the save: those edits now build on what it wrote.
            setPending({ ...later, from: saved })
          }
          return true
        } catch (failure) {
          if (attempt < 3 && isConflict(failure)) continue
          throw failure
        }
      }
    } catch (failure) {
      setError({ action: 'save', code: toDeviceErrorCode(failure) })
      return false
    } finally {
      setSaving(false)
    }
  }, [setPending, store])

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    // Wait for a save already running, then save anything edited since.
    if (inFlight.current) await inFlight.current
    const run = save()
    inFlight.current = run
    try {
      return await run
    } finally {
      if (inFlight.current === run) inFlight.current = null
    }
  }, [save])

  const schedule = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      timer.current = null
      void flush()
    }, saveDelayMs)
  }, [flush, saveDelayMs])

  /** What edits made now are begun on: unsaved ones keep theirs. */
  const basis = useCallback((now: NonNullable<ReturnType<typeof current>>) => {
    return 'from' in now && !now.saved ? now.from : content(now.info, now.files)
  }, [])

  const change = useCallback(
    (next: (now: { info: LoadInfo; files: Record<string, string> }) => Partial<Pending>) => {
      const now = current()
      if (!now) return
      const files = { ...now.files }
      const changed = next({ ...now, files })
      const from = basis(now)
      setPending({ id: now.id, info: now.info, files, from, saved: false, ...changed })
      schedule()
    },
    [basis, current, schedule, setPending],
  )

  const edit = useCallback<SetActions['edit']>(
    (apply) => change(({ info }) => ({ info: apply(info) })),
    [change],
  )

  const bindSample = useCallback<SetActions['bindSample']>(
    (path, sampleId) =>
      change(({ files }) => ({ files: { ...files, [path.toLowerCase()]: sampleId } })),
    [change],
  )

  const restore = useCallback(
    async (version: SetVersion) => {
      const now = current()
      if (!now || version.setId !== now.id) return false
      setPending({
        from: basis(now),
        id: version.setId,
        info: structuredClone(version.info),
        files: { ...version.files },
        saved: false,
      })
      return flush()
    },
    [basis, current, flush, setPending],
  )

  // Switching Sets saves the edits of the one being left; they carry their own Set id.
  useEffect(() => {
    const edits = pendingRef.current
    if (edits && edits.id !== activeId && !edits.saved) void flush()
  }, [activeId, flush])

  // Edits the store now shows, or that a newer save replaced, no longer need layering.
  useEffect(() => {
    if (!pending?.saved) return
    if (
      !base ||
      base.id !== pending.id ||
      content(base.info, base.files) === content(pending.info, pending.files) ||
      base.updatedAt > (pending.updatedAt ?? 0)
    ) {
      setPending(null)
    }
  }, [base, pending, setPending])

  // Save when the page goes away, and when the hook unmounts.
  useEffect(() => {
    const onHide = () => void flush()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      void flush()
    }
  }, [flush])

  // The versions follow the store, so a save anywhere updates them.
  useEffect(() => {
    if (activeId === null) {
      setVersions([])
      return
    }
    let live = true
    let reads = 0
    const reload = async () => {
      const read = ++reads
      try {
        const list = await store.versions(activeId)
        if (live && read === reads) setVersions(list)
      } catch (failure) {
        if (live && read === reads)
          setError({ action: 'versions', code: toDeviceErrorCode(failure) })
      }
    }
    void reload()
    const stop = store.subscribe(() => void reload())
    return () => {
      live = false
      stop()
    }
  }, [activeId, store])

  const now = useMemo(() => {
    if (!base) return null
    if (pending && pending.id === base.id) return pending
    return { id: base.id, info: base.info, files: base.files }
  }, [base, pending])
  const info = now?.info ?? null
  const files = useMemo(() => now?.files ?? {}, [now])

  // Reads the Library samples the Set uses that haven't been read yet.
  useEffect(() => {
    const wanted = [...new Set(Object.values(files))].filter((id) => !samples.has(id))
    if (wanted.length === 0) return
    let live = true
    void (async () => {
      const found = new Map<string, LibrarySample | null>()
      for (const id of wanted) {
        try {
          found.set(id, (await library.get(id)) ?? null)
        } catch (failure) {
          if (live) setError({ action: 'samples', code: toDeviceErrorCode(failure) })
          return
        }
      }
      if (live) setSamples((known) => new Map([...known, ...found]))
    })()
    return () => {
      live = false
    }
  }, [files, library, samples])

  const paths = useMemo(() => (info ? manifestPaths(info) : []), [info])
  const loading = paths.some((path) => {
    const id = ownValue(files, path.toLowerCase())
    return id !== undefined && !samples.has(id)
  })
  // Once a Set has loaded it stays ready: a sample bound later just shows no header until read.
  const [loadedId, setLoadedId] = useState<SetId | null>(null)
  const baseId = base?.id ?? null
  useEffect(() => {
    if (!loading && baseId !== null) setLoadedId(baseId)
  }, [loading, baseId])

  const wav = useMemo(() => {
    const result = new Map<string, WavInfo | null>()
    for (const [path, id] of Object.entries(files)) {
      const sample = samples.get(id)
      if (sample !== undefined) result.set(path, sample?.md7.info ?? null)
    }
    for (const path of paths) {
      if (ownValue(files, path.toLowerCase()) === undefined) result.set(path.toLowerCase(), null)
    }
    return result
  }, [files, samples, paths])

  const entries = useMemo(() => {
    const listing: CardEntry[] = []
    const folders = new Set<string>()
    for (const path of paths) {
      const sample = samples.get(ownValue(files, path.toLowerCase()) ?? '')
      if (!sample) continue
      const missing: string[] = []
      for (let dir = parentPath(path); dir !== '' && !folders.has(dir); dir = parentPath(dir)) {
        folders.add(dir)
        missing.unshift(dir)
      }
      listing.push(...missing.map((dir): CardEntry => ({ path: dir, kind: 'dir' })))
      listing.push({ path, kind: 'file', size: sample.md7.bytes })
    }
    return listing
  }, [files, paths, samples])

  const issues = useMemo(() => {
    if (!info || loading) return []
    const headers = new Map<string, WavInfo | null>()
    for (const entry of entries) {
      const header = wav.get(entry.path.toLowerCase())
      if (entry.kind === 'file' && header) headers.set(entry.path, header)
    }
    return validate(info, entries, headers, utf8Length(serialiseLoadInfo(info)))
  }, [info, loading, entries, wav])

  const filesRef = useRef(files)
  filesRef.current = files
  const source = useMemo<AudioSource>(
    () => ({
      read: (path) => {
        const id = ownValue(filesRef.current, path.toLowerCase())
        if (id === undefined) return Promise.reject(new WorkspaceError('not-found'))
        return library.readMd7(id)
      },
    }),
    [library],
  )

  const record = useMemo<SetRecord | null>(
    () => base && now && { ...base, info: now.info, files: now.files },
    [base, now],
  )

  const clearError = useCallback(() => setError(null), [])

  const state: SetState = {
    status: !base ? 'none' : loading && loadedId !== base.id ? 'loading' : 'ready',
    id: base?.id ?? null,
    record,
    info: info ?? emptyInfo,
    files,
    paths,
    samples,
    wav,
    entries,
    issues,
    versions,
    dirty: Boolean(pending && !pending.saved && pending.id === base?.id),
    saving,
    source,
    error,
  }
  const actions = useMemo<SetActions>(
    () => ({ edit, bindSample, restore, flush, clearError }),
    [edit, bindSample, restore, flush, clearError],
  )
  return { state, actions }
}

/** What an absent Set shows: no slots and an empty kit. */
const emptyInfo = emptyLoadInfo()

export type SetController = ReturnType<typeof useSet>
