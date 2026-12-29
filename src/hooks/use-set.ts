/**
 * The active Set (docs/plan/sets-build.md §2): its manifest and the Library sample behind each
 * file, validated as if it were on a card, with edits saved automatically and versions for undo.
 *
 * Edits go into a pending copy layered over the stored Set and are saved after a short pause, when
 * another Set is selected and on unmount. A page that goes away first can't finish a save, so it
 * keeps them for the next load (`@/lib/sets/unsaved-edits`), which `useSets` starts by saving.
 *
 * If the stored Set changed after the edits were begun (another tab saved it), they don't replace
 * it: they are kept as a version and reported as a `conflict`.
 *
 * Edits can be undone and redone (`@/lib/sets/set-history`), as edits themselves, so they save the
 * same way. The history is for the Set as it stands: selecting another Set, or the stored Set
 * changing from elsewhere, clears it.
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
import { saveEdits } from '@/lib/sets/save-edits'
import {
  contentKey,
  EMPTY_HISTORY,
  recordEdit,
  redoStep,
  undoStep,
  usedFiles,
  type ControlUse,
  type SetChange,
  type SetContent,
  type SetHistory,
} from '@/lib/sets/set-history'
import type { SetId, SetRecord, SetVersion } from '@/lib/sets/types'
import { forgetUnsavedEdits, keepUnsavedEdits } from '@/lib/sets/unsaved-edits'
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
  /** What `undo` would take back, or null when there's nothing to undo. */
  undo: SetChange | null
  /** What `redo` would make again. */
  redo: SetChange | null
  /** Reads a card path's audio from the Library sample the Set binds it to. */
  source: AudioSource
  error: { action: SetAction; code: DeviceErrorCode } | null
}

export interface SetActions {
  /**
   * Applies one of the `model.ts` edits. Throws its `RangeError` for bad arguments. Given the
   * control it came from, a run of edits from that control is one step to undo.
   */
  edit: (change: (info: LoadInfo) => LoadInfo, from?: ControlUse) => void
  /** Makes every edit until `run` is done one step to undo. */
  asOneStep: <T>(run: () => Promise<T>) => Promise<T>
  /**
   * Takes back the last edit, and says what it was. Null when there's nothing to undo, or an action
   * of several edits is still running.
   */
  undo: () => SetChange | null
  /** Makes the last undone edit again. */
  redo: () => SetChange | null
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
  /** `contentKey()` of the Set the edits were begun on. */
  from: string
  /** When the last of them was made. */
  at: number
  /** Saved to the store, but the stored Set the hook has may not show it yet. */
  saved: boolean
  /** `updatedAt` it was saved with. */
  updatedAt?: number
}

/** The history, and the Set it is for: its id and `contentKey()`. */
interface Tracked {
  id: SetId | null
  key: string
  history: SetHistory
}

const UNTRACKED: Tracked = { id: null, key: '', history: EMPTY_HISTORY }

/** A Set as it would be saved. */
const asSaved = ({ info, files }: SetContent): SetContent => ({
  info,
  files: usedFiles({ info, files }),
})

export function useSet(
  sets: SetsController,
  options: {
    saveDelayMs?: number
    /** The Sets are still being read, or the first one made: with none active, it is on its way. */
    waiting?: boolean
  } = {},
): { state: SetState; actions: SetActions } {
  const { saveDelayMs = SET_SAVE_DELAY_MS, waiting = false } = options
  const { kind, sets: store, library } = useDevice()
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
  /** `contentKey()` of what it is saving. */
  const writing = useRef<string | null>(null)
  /** Names this page's edits among those kept for the next load. */
  const [page] = useState(() => crypto.randomUUID())
  const [tracked, setTrackedState] = useState(UNTRACKED)
  const trackedRef = useRef(UNTRACKED)
  // The action `asOneStep` is running, if any, and how many it has run.
  const group = useRef<number | undefined>(undefined)
  const groups = useRef(0)

  const setPending = useCallback((next: Pending | null) => {
    pendingRef.current = next
    setPendingState(next)
  }, [])

  const setTracked = useCallback((next: Tracked) => {
    trackedRef.current = next
    setTrackedState(next)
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
    const saved = contentKey(asSaved(edits))
    writing.current = saved
    try {
      const outcome = await saveEdits(store, { ...edits, from: [edits.from] })
      if (outcome.status !== 'saved') {
        if (pendingRef.current === edits) setPending(null)
        if (outcome.status === 'conflict') {
          setError({ action: 'conflict', code: 'workspace.conflict' })
        }
        return false
      }
      const { files, updatedAt } = outcome
      const later = pendingRef.current
      if (later === edits) {
        setPending({ ...edits, files, saved: true, updatedAt })
      } else if (later?.id === edits.id && later.from === edits.from) {
        // Edited during the save: those edits now build on what it wrote.
        setPending({ ...later, from: saved })
      }
      return true
    } catch (failure) {
      setError({ action: 'save', code: toDeviceErrorCode(failure) })
      return false
    } finally {
      writing.current = null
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
    return 'from' in now && !now.saved ? now.from : contentKey(now)
  }, [])

  /** The history, if it is for the Set as it stands. */
  const historyOf = useCallback((id: SetId, now: SetContent) => {
    const { id: trackedId, key, history } = trackedRef.current
    return trackedId === id && key === contentKey(asSaved(now)) ? history : EMPTY_HISTORY
  }, [])

  const change = useCallback(
    (next: (now: SetContent) => Partial<SetContent>, control?: ControlUse) => {
      const now = current()
      if (!now) return
      const before = { info: now.info, files: now.files }
      const after = { ...before, ...next(before) }
      const history = recordEdit(historyOf(now.id, before), asSaved(before), asSaved(after), {
        ...control,
        group: group.current,
        at: Date.now(),
      })
      setTracked({ id: now.id, key: contentKey(asSaved(after)), history })
      setPending({
        id: now.id,
        info: after.info,
        files: { ...after.files },
        from: basis(now),
        at: Date.now(),
        saved: false,
      })
      schedule()
    },
    [basis, current, historyOf, schedule, setPending, setTracked],
  )

  const edit = useCallback<SetActions['edit']>(
    (apply, from) => change(({ info }) => ({ info: apply(info) }), from),
    [change],
  )

  const bindSample = useCallback<SetActions['bindSample']>(
    (path, sampleId) =>
      change(({ files }) => ({ files: { ...files, [path.toLowerCase()]: sampleId } })),
    [change],
  )

  const asOneStep = useCallback<SetActions['asOneStep']>(async (run) => {
    // Inside another, it is part of that one's step.
    if (group.current !== undefined) return run()
    group.current = ++groups.current
    try {
      return await run()
    } finally {
      group.current = undefined
    }
  }, [])

  /** Reads again the samples `files` brings back: one may have left the Library since. */
  const rereadSamples = useCallback((from: SetContent['files'], files: SetContent['files']) => {
    const kept = new Set(Object.values(from))
    const back = new Set(Object.values(files).filter((id) => !kept.has(id)))
    if (back.size === 0) return
    setSamples((known) => new Map([...known].filter(([id]) => !back.has(id))))
  }, [])

  const travel = useCallback(
    (step: typeof undoStep) => {
      const now = current()
      if (!now || group.current !== undefined) return null
      const moved = step(historyOf(now.id, now))
      if (!moved) return null
      const { info, files } = moved.content
      setTracked({ id: now.id, key: contentKey(moved.content), history: moved.history })
      rereadSamples(now.files, files)
      setPending({
        id: now.id,
        info,
        files: { ...files },
        from: basis(now),
        at: Date.now(),
        saved: false,
      })
      schedule()
      return moved.change
    },
    [basis, current, historyOf, rereadSamples, schedule, setPending, setTracked],
  )

  const undo = useCallback(() => travel(undoStep), [travel])
  const redo = useCallback(() => travel(redoStep), [travel])

  const restore = useCallback(
    async (version: SetVersion) => {
      const now = current()
      if (!now || version.setId !== now.id) return false
      rereadSamples(now.files, version.files)
      change(() => ({ info: structuredClone(version.info), files: version.files }))
      return flush()
    },
    [change, current, flush, rereadSamples],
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
      contentKey(base) === contentKey(pending) ||
      base.updatedAt > (pending.updatedAt ?? 0)
    ) {
      setPending(null)
    }
  }, [base, pending, setPending])

  // Save when the hook unmounts.
  useEffect(() => () => void flush(), [flush])

  // Keep edits for the next load when the page goes away. No save is started: it could be cut off
  // between its writes. A page that comes back still has its timer, and saves them itself.
  useEffect(() => {
    const onHide = () => {
      const edits = pendingRef.current
      if (!edits || edits.saved) return
      const { id, info, files, at } = edits
      // They may build on a save that lands without this page hearing of it.
      const from = writing.current === null ? [edits.from] : [edits.from, writing.current]
      // The emulator's Sets go with the page, so there would be nothing to save them to.
      const kept = kind === 'real' && keepUnsavedEdits(page, { id, info, files, from, at })
      if (!kept) void flush()
    }
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
  }, [flush, kind, page])

  // A page that was only set aside, and came back, may have kept edits it has saved since.
  useEffect(() => {
    if (!pending || pending.saved) forgetUnsavedEdits(page)
  }, [page, pending])

  // Edits an earlier page kept that couldn't be saved as they were.
  const { keptError } = sets.state
  useEffect(() => {
    if (keptError) setError(keptError)
  }, [keptError])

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

  // Another Set, or the stored one changed from elsewhere: its steps no longer lead anywhere.
  useEffect(() => {
    if (tracked.id === null) return
    if (now?.id !== tracked.id || contentKey(asSaved(now)) !== tracked.key) setTracked(UNTRACKED)
  }, [now, tracked, setTracked])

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
    status: base
      ? loading && loadedId !== base.id
        ? 'loading'
        : 'ready'
      : // One just made is active a moment before the list holds it.
        waiting || activeId !== null
        ? 'loading'
        : 'none',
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
    undo: tracked.history.past.at(-1)?.change ?? null,
    redo: tracked.history.future.at(-1)?.change ?? null,
    source,
    error,
  }
  const actions = useMemo<SetActions>(
    () => ({ edit, asOneStep, undo, redo, bindSample, restore, flush, clearError }),
    [edit, asOneStep, undo, redo, bindSample, restore, flush, clearError],
  )
  return { state, actions }
}

/** What an absent Set shows: no slots and an empty kit. */
const emptyInfo = emptyLoadInfo()

export type SetController = ReturnType<typeof useSet>
