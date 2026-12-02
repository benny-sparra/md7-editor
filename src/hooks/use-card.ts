/**
 * The open SD card: its files, the manifest being edited, WAV headers read so far, validation and
 * saving (docs/v1-spec.md §4).
 */
import { useCallback, useMemo, useRef, useState } from 'react'

import { saveManifest } from '@/lib/card/adapters/save-manifest'
import { backupFileName, buildBackupZip } from '@/lib/card/backup-zip'
import { parentPath, type CardEntry, type CardStore } from '@/lib/card/card-store'
import { emptyLoadInfo, parseLoadInfo, utf8Length } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, MANIFEST_TMP_PATH, type Issue, type LoadInfo } from '@/lib/card/types'
import { validate } from '@/lib/card/validate'
import { useDevice } from '@/lib/device/device-provider'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { probeWav } from '@/lib/device/probe-wav'
import type { WavInfo } from '@/lib/wav/types'
import type { CardSnapshot } from '@/lib/workspace/types'

type CardAction = 'open' | 'load' | 'probe' | 'backup' | 'save' | 'write' | 'remove'

interface CardError {
  action: CardAction
  code: DeviceErrorCode
  path?: string
}

/** The backup zip downloaded before the first write to this card in the session. */
interface BackupZip {
  fileName: string
  takenAt: number
}

export interface CardState {
  status: 'closed' | 'opening' | 'loading' | 'ready'
  store: CardStore | null
  label: string | null
  writable: boolean
  /** Every entry on the card, as `walk()` lists them. */
  entries: readonly CardEntry[]
  /** The manifest being edited. An empty one when the card has none. */
  info: LoadInfo
  /** The manifest text on the card, or `null` when it has none. */
  manifestText: string | null
  /** WAV headers read so far, by card path; `null` for a file that isn't a readable WAV. */
  wav: ReadonlyMap<string, WavInfo | null>
  /** Header reads in flight. */
  probing: number
  /**
   * Parse findings for the manifest on the card plus validation of the edited manifest. Once
   * there are edits, only validation is listed: saving rewrites the manifest cleanly.
   */
  issues: readonly Issue[]
  /** The edited manifest differs from the one on the card. */
  dirty: boolean
  saving: boolean
  /** The manifest saved to the workspace before this card's first save in the session. */
  backup: CardSnapshot | null
  /**
   * The zip of the manifest and its WAVs downloaded before the first write to this card in the
   * session (docs/v1-spec.md §4.3). `null` until then, and for a card with no manifest.
   */
  backupZip: BackupZip | null
  error: CardError | null
}

export interface CardActions {
  /** Asks the device for a card and loads it. Resolves false if the user cancelled or it failed. */
  open: () => Promise<boolean>
  close: () => void
  /** Lists the card again and, when there are no edits, reloads the manifest. */
  rescan: () => Promise<void>
  /** Reads the headers of `paths` not read yet (all of them with `force`). */
  probe: (
    paths: readonly string[],
    options?: { force?: boolean },
  ) => Promise<ReadonlyMap<string, WavInfo | null>>
  /** Applies one of the `model.ts` edits. Throws its `RangeError` for bad arguments. */
  edit: (change: (info: LoadInfo) => LoadInfo) => void
  /** Replaces the edited manifest with `text`, such as a snapshot being restored. */
  restore: (text: string) => void
  /**
   * Writes the manifest. The first write of the session (this, `writeFile` or `removeStaleTemp`)
   * first downloads the backup zip; the first save also keeps the old manifest in the workspace.
   */
  save: () => Promise<boolean>
  /** Writes a file (a sample being copied in) and reads its header. Resolves null on failure. */
  writeFile: (path: string, data: Uint8Array) => Promise<WavInfo | null | undefined>
  /** Deletes a stale `load_info.json.tmp` (ref 06 §8). */
  removeStaleTemp: () => Promise<boolean>
  clearError: () => void
}

interface Core {
  status: CardState['status']
  store: CardStore | null
  entries: CardEntry[]
  info: LoadInfo
  manifestText: string | null
  /** Serialised form of the manifest as loaded; `dirty` compares against it. */
  baseline: string
  parseIssues: Issue[]
  wav: Map<string, WavInfo | null>
  probing: number
  saving: boolean
  backup: CardSnapshot | null
  backupZip: BackupZip | null
  error: CardError | null
}

const closed = (): Core => {
  const info = emptyLoadInfo()
  return {
    status: 'closed',
    store: null,
    entries: [],
    info,
    manifestText: null,
    baseline: serialiseLoadInfo(info),
    parseIssues: [],
    wav: new Map(),
    probing: 0,
    saving: false,
    backup: null,
    backupZip: null,
    error: null,
  }
}

const decoder = new TextDecoder()

async function listCard(store: CardStore): Promise<CardEntry[]> {
  const entries: CardEntry[] = []
  for await (const entry of store.walk()) entries.push(entry)
  return entries
}

async function readManifest(store: CardStore, entries: readonly CardEntry[]) {
  if (!entries.some((entry) => entry.kind === 'file' && entry.path === MANIFEST_PATH)) {
    return { text: null, info: emptyLoadInfo(), issues: [] }
  }
  const text = decoder.decode(await store.read(MANIFEST_PATH))
  return { text, ...parseLoadInfo(text) }
}

/** Card paths of the slot files, as the card spells them (FAT matching ignores case). */
function slotFilePaths(info: LoadInfo, entries: readonly CardEntry[]): string[] {
  const files = new Map<string, string>()
  for (const entry of entries) {
    if (entry.kind === 'file') files.set(entry.path.toLowerCase(), entry.path)
  }
  return info.slots.flatMap((record) => files.get(record.file.toLowerCase()) ?? [])
}

/** `entries` with `path` added or resized, and its parent folders added. */
function withFile(entries: readonly CardEntry[], path: string, size: number): CardEntry[] {
  const next = entries.filter((entry) => entry.path !== path)
  const known = new Set(next.map((entry) => entry.path))
  const folders: CardEntry[] = []
  for (let dir = parentPath(path); dir !== '' && !known.has(dir); dir = parentPath(dir)) {
    folders.unshift({ path: dir, kind: 'dir' })
  }
  return [...next, ...folders, { path, kind: 'file', size }]
}

export function useCard(): { state: CardState; actions: CardActions } {
  const device = useDevice()
  const [core, setCore] = useState(closed)
  // The latest state, so async actions build on it rather than on a stale render.
  const ref = useRef(core)
  // Bumped when a different card is opened or the card is closed, so late results are dropped.
  const generation = useRef(0)
  // The backup zip for this card, once started, so concurrent first writes share one download.
  const zipping = useRef<Promise<void> | null>(null)

  const update = useCallback((change: (current: Core) => Core) => {
    ref.current = change(ref.current)
    setCore(ref.current)
  }, [])

  const fail = useCallback(
    (action: CardAction, error: unknown, path?: string) => {
      const code = toDeviceErrorCode(error)
      update((current) => ({ ...current, error: path ? { action, code, path } : { action, code } }))
    },
    [update],
  )

  /**
   * Downloads the backup zip before the first write to this card in the session. Rejects, and
   * tries again next time, if the card can't be read: the caller then mustn't write.
   */
  const backUpFirst = useCallback(() => {
    const { store, entries, manifestText } = ref.current
    if (!store) return Promise.resolve()
    const gen = generation.current
    zipping.current ??= (async () => {
      // A card with no manifest references no WAVs, so there's nothing to keep.
      if (manifestText === null) return
      const { info } = parseLoadInfo(manifestText)
      const bytes = await buildBackupZip(store, entries, info)
      if (gen !== generation.current) return
      const zip = { fileName: backupFileName(store.label), takenAt: Date.now() }
      device.download(bytes, zip.fileName, 'application/zip')
      update((current) => ({ ...current, backupZip: zip }))
    })().catch((error: unknown) => {
      if (gen === generation.current) zipping.current = null
      throw error
    })
    return zipping.current
  }, [device, update])

  const probe = useCallback<CardActions['probe']>(
    async (paths, options = {}) => {
      const { store, wav, entries } = ref.current
      const found = new Map<string, WavInfo | null>()
      if (!store) return found
      const gen = generation.current
      const sizes = new Map(entries.map((entry) => [entry.path, entry.size]))
      const todo = [...new Set(paths)].filter((path) => {
        if (!options.force && wav.has(path)) {
          found.set(path, wav.get(path) ?? null)
          return false
        }
        return true
      })
      if (todo.length === 0) return found
      update((current) => ({ ...current, probing: current.probing + todo.length }))
      for (const path of todo) {
        let info: WavInfo | null
        try {
          info = await probeWav(store, path, sizes.get(path))
        } catch (error) {
          if (gen !== generation.current) return found
          fail('probe', error, path)
          info = null
        }
        if (gen !== generation.current) return found
        found.set(path, info)
        update((current) => ({
          ...current,
          probing: current.probing - 1,
          wav: new Map(current.wav).set(path, info),
        }))
      }
      return found
    },
    [fail, update],
  )

  /** Reads the listing and, unless `keepEdits`, the manifest; then the slot files' headers. */
  const load = useCallback(
    async (store: CardStore, keepEdits: boolean) => {
      const gen = generation.current
      try {
        const entries = await listCard(store)
        const manifest = keepEdits ? null : await readManifest(store, entries)
        if (gen !== generation.current) return
        const present = new Set(entries.map((entry) => entry.path))
        update((current) => {
          const wav = new Map([...current.wav].filter(([path]) => present.has(path)))
          if (!manifest) return { ...current, status: 'ready', entries, wav, error: null }
          return {
            ...current,
            status: 'ready',
            entries,
            wav,
            info: manifest.info,
            manifestText: manifest.text,
            baseline: serialiseLoadInfo(manifest.info),
            parseIssues: manifest.issues,
            error: null,
          }
        })
      } catch (error) {
        if (gen !== generation.current) return
        update((current) => ({ ...current, status: current.entries.length ? 'ready' : 'closed' }))
        fail('load', error)
        return
      }
      await probe(slotFilePaths(ref.current.info, ref.current.entries))
    },
    [fail, probe, update],
  )

  const open = useCallback(async () => {
    const previous = ref.current
    update((current) => ({ ...current, status: 'opening', error: null }))
    let store: CardStore | null
    try {
      store = await device.openCard()
    } catch (error) {
      update((current) => ({ ...current, status: previous.status }))
      fail('open', error)
      return false
    }
    if (!store) {
      update((current) => ({ ...current, status: previous.status }))
      return false
    }
    generation.current++
    zipping.current = null
    update(() => ({ ...closed(), status: 'loading', store }))
    await load(store, false)
    return ref.current.store === store && ref.current.error?.action !== 'load'
  }, [device, fail, load, update])

  const close = useCallback(() => {
    generation.current++
    zipping.current = null
    update(() => closed())
  }, [update])

  const rescan = useCallback(async () => {
    const { store, info, baseline } = ref.current
    if (!store) return
    await load(store, serialiseLoadInfo(info) !== baseline)
  }, [load])

  const edit = useCallback(
    (change: (info: LoadInfo) => LoadInfo) => {
      const info = change(ref.current.info)
      update((current) => ({ ...current, info }))
    },
    [update],
  )

  const restore = useCallback(
    (text: string) => {
      const { info } = parseLoadInfo(text)
      update((current) => ({ ...current, info }))
    },
    [update],
  )

  const save = useCallback(async () => {
    const { store, info, manifestText, backup, saving } = ref.current
    if (!store || saving) return false
    const gen = generation.current
    const text = serialiseLoadInfo(info)
    update((current) => ({ ...current, saving: true, error: null }))
    try {
      await backUpFirst()
    } catch (error) {
      if (gen !== generation.current) return false
      update((current) => ({ ...current, saving: false }))
      fail('backup', error)
      return false
    }
    if (gen !== generation.current) return false
    let taken = backup
    try {
      if (!taken && manifestText !== null) {
        taken = { cardLabel: store.label, takenAt: Date.now(), manifestText }
        await device.snapshots.add(taken)
      }
      await saveManifest(store, text)
    } catch (error) {
      if (gen !== generation.current) return false
      update((current) => ({ ...current, saving: false, backup: taken ?? current.backup }))
      fail('save', error)
      return false
    }
    if (gen !== generation.current) return true
    update((current) => ({
      ...current,
      saving: false,
      backup: taken,
      manifestText: text,
      baseline: text,
      parseIssues: [],
      entries: withFile(
        current.entries.filter((entry) => entry.path !== MANIFEST_TMP_PATH),
        MANIFEST_PATH,
        utf8Length(text),
      ),
    }))
    return true
  }, [backUpFirst, device, fail, update])

  const writeFile = useCallback<CardActions['writeFile']>(
    async (path, data) => {
      const { store } = ref.current
      if (!store) return undefined
      const gen = generation.current
      try {
        await backUpFirst()
      } catch (error) {
        if (gen === generation.current) fail('backup', error)
        return undefined
      }
      if (gen !== generation.current) return undefined
      try {
        await store.write(path, data)
      } catch (error) {
        if (gen === generation.current) fail('write', error, path)
        return undefined
      }
      if (gen !== generation.current) return undefined
      update((current) => ({ ...current, entries: withFile(current.entries, path, data.length) }))
      return (await probe([path], { force: true })).get(path)
    },
    [backUpFirst, fail, probe, update],
  )

  const removeStaleTemp = useCallback(async () => {
    const { store } = ref.current
    if (!store) return false
    try {
      await backUpFirst()
    } catch (error) {
      fail('backup', error)
      return false
    }
    try {
      await store.remove(MANIFEST_TMP_PATH)
    } catch (error) {
      fail('remove', error, MANIFEST_TMP_PATH)
      return false
    }
    update((current) => ({
      ...current,
      entries: current.entries.filter((entry) => entry.path !== MANIFEST_TMP_PATH),
    }))
    return true
  }, [backUpFirst, fail, update])

  const clearError = useCallback(() => update((current) => ({ ...current, error: null })), [update])

  const serialised = useMemo(() => serialiseLoadInfo(core.info), [core.info])
  const dirty = serialised !== core.baseline
  const issues = useMemo(() => {
    if (core.status !== 'ready') return []
    if (dirty) return validate(core.info, core.entries, core.wav, utf8Length(serialised))
    return [...core.parseIssues, ...validate(core.info, core.entries, core.wav)]
  }, [core.status, core.info, core.entries, core.wav, core.parseIssues, dirty, serialised])

  const state: CardState = {
    status: core.status,
    store: core.store,
    label: core.store?.label ?? null,
    writable: core.store?.writable ?? false,
    entries: core.entries,
    info: core.info,
    manifestText: core.manifestText,
    wav: core.wav,
    probing: core.probing,
    issues,
    dirty,
    saving: core.saving,
    backup: core.backup,
    backupZip: core.backupZip,
    error: core.error,
  }
  const actions = useMemo<CardActions>(
    () => ({
      open,
      close,
      rescan,
      probe,
      edit,
      restore,
      save,
      writeFile,
      removeStaleTemp,
      clearError,
    }),
    [open, close, rescan, probe, edit, restore, save, writeFile, removeStaleTemp, clearError],
  )
  return { state, actions }
}

export type CardController = ReturnType<typeof useCard>
