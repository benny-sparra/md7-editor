/**
 * The open SD card: its files, its manifest, WAV headers read so far and validation
 * (docs/v1-spec.md §4). Editing happens in the active Set (`useSet`); the card is something to
 * apply a Set to or import one from (docs/plan/sets-build.md §2). Applying keeps the session
 * backup: the first write to a card downloads the backup zip and keeps its old manifest.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { DeviceCardStore, isSyncingStore } from '@/lib/card/adapters/device-card-store'
import { backupFileName, buildBackupZip } from '@/lib/card/backup-zip'
import { baseName, CardStoreError, type CardEntry, type CardStore } from '@/lib/card/card-store'
import { findFile, saveManifest } from '@/lib/card/adapters/save-manifest'
import { emptyLoadInfo, parseLoadInfo, tooLargeIssue } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import {
  LIMITS,
  MANIFEST_PATH,
  MANIFEST_TMP_PATH,
  type Issue,
  type LoadInfo,
} from '@/lib/card/types'
import { validate } from '@/lib/card/validate'
import { useDevice } from '@/lib/device/device-provider'
import type { Device } from '@/lib/device/types'
import { toDeviceErrorCode, type DeviceErrorCode } from '@/lib/device/errors'
import { connectedUsbPort } from '@/lib/midi/detect'
import {
  PATCHES_MAX_BYTES,
  PATCHES_PATH,
  mergeCardPatches,
  parseCardPatches,
  serialiseCardPatches,
  type CardPatches,
  type EditedPatch,
  type PatchVersionChange,
} from '@/lib/patches/card-patches'
import type { Md7Session } from '@/lib/sysex/session'
import { shareMd7, type Md7Handle } from '@/lib/sysex/shared'
import { probeWav } from '@/lib/device/probe-wav'
import { applyPlan, type ApplyOptions, type ApplyProgress } from '@/lib/sets/apply'
import { SetSyncError, type SetSyncStep } from '@/lib/sets/errors'
import {
  ACTIVE_PATH,
  activeOnCard,
  noCardSets,
  readCardSets,
  readManifestFile,
  setFilePath,
  type CardSets,
} from '@/lib/sets/card-sets'
import { readCardManifest } from '@/lib/sets/drift'
import { importCard, knownSamples, librarySamples } from '@/lib/sets/import-card'
import {
  planActivate,
  planApply,
  readCardState,
  renameSetPaths,
  type ApplyPlan,
  type CardWrites,
} from '@/lib/sets/plan-apply'
import type { SetId, SetRecord, SetStore } from '@/lib/sets/types'
import type { WavInfo } from '@/lib/wav/types'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { CardSnapshot } from '@/lib/workspace/types'
import type { ImportSource } from './use-import'
import type { SetsActions } from './use-sets'

export type CardAction =
  | 'open'
  | 'load'
  | 'probe'
  | 'backup'
  | 'plan'
  | 'apply'
  | 'activate'
  | 'import'
  | 'remove'
  | 'patches'

interface CardError {
  action: CardAction
  code: DeviceErrorCode
  path?: string
  /** For a failed apply: the step that stopped it, so the UI can say what the card still holds. */
  step?: SetSyncStep
}

/** A plan for applying one Set to the open card. */
export interface SetPlan extends ApplyPlan {
  setId: SetId
  /** The card the plan was made for; applying to another card is refused. */
  cardLabel: string
}

/** What `importAsSet` made. */
interface ImportedSet {
  setId: SetId
  /** Files the manifest uses that couldn't be added to the Library (`importCard`). */
  issues: Issue[]
}

/** What `savePatchEdits` did. */
type PatchSaveResult =
  | {
      status: 'done'
      /** Patches left as the card has them, as their version came from somewhere else. */
      conflicts: readonly number[]
      /** The card's `patches.txt` is some other file, so nothing was saved. */
      foreign: boolean
    }
  | { status: 'failed'; code: DeviceErrorCode }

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
  /** The card's manifest. An empty one when the card has none. */
  info: LoadInfo
  /** The manifest text on the card, or `null` when it has none. */
  manifestText: string | null
  /** The card is the MD-7's own, reached over USB, not a folder. */
  viaDevice: boolean
  /** Whether the MD-7 over USB plays edited patches from its card; null for a folder, which can't say. */
  playsPatches: boolean | null
  /** The sets in the card's `SETS/` folder (docs/plan/sysex-sync.md §5). */
  cardSets: CardSets
  /** Which of `cardSets` the card plays, and whether `load_info.json` has changed since. */
  activeSet: { id: string | null; changed: boolean }
  /** WAV headers read so far, by card path; `null` for a file that isn't a readable WAV. */
  wav: ReadonlyMap<string, WavInfo | null>
  /** Header reads in flight. */
  probing: number
  /** Parse findings for the manifest on the card plus validation of it against the card. */
  issues: readonly Issue[]
  /** A plan, apply or import is running. */
  busy: 'planning' | 'applying' | 'importing' | null
  /** How far the apply in progress has got. */
  progress: ApplyProgress | null
  /**
   * The Set this card plays (sets-build.md §2): the one `SETS/` says, else the one whose last
   * apply wrote its manifest. Found when the card is opened or after a write or import.
   */
  matchedSetId: SetId | null
  /** The manifest saved to the workspace before this card's first apply in the session. */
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
  /**
   * Connects to the MD-7's own card over its USB MIDI port (docs/plan/sysex-sync.md §3). Resolves
   * false if no MD-7 answered or it has no card.
   */
  openDevice: () => Promise<boolean>
  /** Stops the apply in progress at the next file. The card keeps the manifest it had. */
  cancel: () => void
  close: () => void
  /** Lists the card again and reloads the manifest. */
  rescan: () => Promise<void>
  /** Reads the headers of `paths` not read yet (all of them with `force`). */
  probe: (
    paths: readonly string[],
    options?: { force?: boolean },
  ) => Promise<ReadonlyMap<string, WavInfo | null>>
  /**
   * Works out what applying `set` to the card would write (`planApply`), reading the card afresh.
   * Resolves null on failure.
   */
  plan: (set: SetRecord, options?: { activate?: boolean }) => Promise<SetPlan | null>
  /** Makes a set already on the card the one the MD-7 plays. No audio is written. */
  activate: (id: SetId) => Promise<boolean>
  /**
   * Carries out a plan. The first write of the session (this, `activate` or `removeStaleTemp`) first downloads
   * the backup zip, and the first apply keeps the card's old manifest in the workspace. On success
   * the Set records the apply and the Library keeps any hashes the plan worked out; on failure
   * the Set is left as it was. Resolves whether it succeeded.
   */
  apply: (plan: SetPlan, options: ApplyOptions) => Promise<boolean>
  /** Keeps the card's contents as a new Set (`importCard`) and makes it active. */
  importAsSet: (name?: string) => Promise<ImportedSet | null>
  /**
   * Replaces a Set's contents with what the card plays, such as edits made on the MD-7. Call it
   * only for that Set. The old contents stay in its versions.
   */
  updateFromCard: (id: SetId) => Promise<ImportedSet | null>
  /** The edited patches in the card's `patches.txt`. Resolves null on failure. */
  readPatches: () => Promise<CardPatches | null>
  /**
   * Replaces the card's edited patches with `patches`. It touches nothing the session's backup
   * would hold, so it doesn't take one. Resolves whether it succeeded.
   */
  savePatches: (patches: readonly EditedPatch[]) => Promise<boolean>
  /**
   * Saves some patches to the MD-7's own card, leaving the others on it alone (`mergeCardPatches`).
   * It needn't be open: only `patches.txt` is read, so the Set in use stays. `folder` saves to the
   * card open as a folder instead; `replace` overwrites versions from elsewhere. A failure is only
   * returned, not put in `error`.
   */
  savePatchEdits: (
    changes: readonly PatchVersionChange[],
    options?: { folder?: boolean; replace?: boolean },
  ) => Promise<PatchSaveResult>
  /** Deletes a stale `load_info.json.tmp` (ref 06 §8). */
  removeStaleTemp: () => Promise<boolean>
  /**
   * A file on the open card as something `useImport` can add to the Library, such as an unused
   * mic take (sets-build.md §2). Null when no card is open. Reading happens when it's imported.
   */
  fileSource: (path: string) => ImportSource | null
  clearError: () => void
}

interface Core {
  status: CardState['status']
  store: CardStore | null
  entries: CardEntry[]
  info: LoadInfo
  manifestText: string | null
  cardSets: CardSets
  parseIssues: Issue[]
  wav: Map<string, WavInfo | null>
  probing: number
  busy: CardState['busy']
  progress: ApplyProgress | null
  matchedSetId: SetId | null
  backup: CardSnapshot | null
  backupZip: BackupZip | null
  error: CardError | null
}

const closed = (): Core => ({
  status: 'closed',
  store: null,
  entries: [],
  info: emptyLoadInfo(),
  manifestText: null,
  cardSets: noCardSets(),
  parseIssues: [],
  wav: new Map(),
  probing: 0,
  busy: null,
  progress: null,
  matchedSetId: null,
  backup: null,
  backupZip: null,
  error: null,
})

const decoder = new TextDecoder()
/** Refuses what isn't text, and keeps a byte order mark, so what it reads can be written back. */
const exactDecoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** The text of `patches.txt`, null when the card has none. One it can't be is `''`. */
async function readPatchesFile(store: CardStore, file: CardEntry | undefined) {
  if (!file) return null
  // Too big for the MD-7 to read, so not one this app wrote.
  if ((file.size ?? 0) > PATCHES_MAX_BYTES) return ''
  const bytes = await store.read(file.path)
  try {
    return exactDecoder.decode(bytes)
  } catch {
    return ''
  }
}

/**
 * Connects to the MD-7's own card through its USB port; null when there is none. Bluetooth is too
 * slow for files, and the card commands need it off. The caller lets go of `handle`.
 */
async function reachDeviceCard(
  device: Device,
): Promise<{ handle: Md7Handle; session: Md7Session; store: DeviceCardStore } | null> {
  const midi = await device.requestMidi()
  const input = connectedUsbPort(midi.inputs())
  const output = connectedUsbPort(midi.outputs())
  if (input === undefined || output === undefined) return null
  const handle = shareMd7(midi, input, output)
  try {
    const session = await handle.session
    return { handle, session, store: await DeviceCardStore.open(session) }
  } catch (error) {
    handle.release()
    throw error
  }
}

async function listCard(store: CardStore): Promise<CardEntry[]> {
  const entries: CardEntry[] = []
  for await (const entry of store.walk()) entries.push(entry)
  return entries
}

async function readManifest(store: CardStore, entries: readonly CardEntry[]) {
  const manifest = findFile(entries, MANIFEST_PATH)
  if (!manifest) return { text: null, info: emptyLoadInfo(), issues: [] }
  const text = await readManifestFile(store, manifest)
  if (text !== null) return { text, ...parseLoadInfo(text) }
  const issues = [tooLargeIssue(manifest.size ?? LIMITS.manifestMaxBytes + 1)]
  return { text: '', info: emptyLoadInfo(), issues }
}

/** Card paths of the slot files, as the card spells them (FAT matching ignores case). */
function slotFilePaths(info: LoadInfo, entries: readonly CardEntry[]): string[] {
  const files = new Map<string, string>()
  for (const entry of entries) {
    if (entry.kind === 'file') files.set(entry.path.toLowerCase(), entry.path)
  }
  return info.slots.flatMap((record) => files.get(record.file.toLowerCase()) ?? [])
}

/**
 * The Set whose last apply wrote `manifestText`: one applied to this card first, then the most
 * recent apply.
 */
async function findApplied(
  sets: SetStore,
  manifestText: string | null | undefined,
  label: string,
): Promise<SetRecord | undefined> {
  if (manifestText === null || manifestText === undefined) return undefined
  const hash = await sha256Hex(manifestText)
  return (await sets.list())
    .filter((set) => set.applied?.manifestHash === hash)
    .sort(
      (a, b) =>
        Number(b.applied?.cardLabel === label) - Number(a.applied?.cardLabel === label) ||
        (b.applied?.at ?? 0) - (a.applied?.at ?? 0),
    )[0]
}

/**
 * The Set this card plays: the one its `SETS/` folder names when this browser has it, else the one
 * last applied with this manifest.
 */
async function findMatch(
  sets: SetStore,
  cardSets: CardSets,
  manifestText: string | null,
  label: string,
): Promise<SetId | null> {
  const active = activeOnCard(cardSets, manifestText ?? undefined)
  const known = active.id === null ? undefined : await sets.get(active.id)
  if (known && !active.changed) return known.id
  const applied = await findApplied(sets, manifestText, label)
  return applied?.id ?? known?.id ?? null
}

/**
 * `sets` lets the card make a Set active: the one matching a card just opened, or one just
 * imported. Without it, matches are only reported in `matchedSetId` and imports only saved.
 */
export function useCard(sets?: Pick<SetsActions, 'select' | 'add'>): {
  state: CardState
  actions: CardActions
} {
  const device = useDevice()
  const [core, setCore] = useState(closed)
  // The latest state, so async actions build on it rather than on a stale render.
  const ref = useRef(core)
  // Bumped when a different card is opened or the card is closed, so late results are dropped.
  const generation = useRef(0)
  // The backup zip for this card, once started, so concurrent first writes share one download.
  const zipping = useRef<Promise<void> | null>(null)
  const setsRef = useRef(sets)
  setsRef.current = sets
  // The hold on the SysEx session behind an open device card, and a way to stop its sync.
  const sessionRef = useRef<Md7Handle | null>(null)
  const stopRef = useRef<AbortController | null>(null)

  const endSession = useCallback(() => {
    sessionRef.current?.release()
    sessionRef.current = null
  }, [])
  useEffect(() => endSession, [endSession])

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
    const { store, entries, manifestText, cardSets } = ref.current
    if (!store) return Promise.resolve()
    const gen = generation.current
    zipping.current ??= (async () => {
      // A card with no manifest or sets references no WAVs, so there's nothing to keep.
      if (manifestText === null && cardSets.sets.length === 0) return
      const { info } = parseLoadInfo(manifestText ?? '')
      const bytes = await buildBackupZip(
        store,
        entries,
        info,
        {
          infos: cardSets.sets.map((set) => set.info),
          paths: [...cardSets.sets.map((set) => setFilePath(set.id)), ACTIVE_PATH],
        },
        // Over USB the samples would take minutes to read. An apply never writes over one, and
        // never removes one there, so the manifests are what could be lost.
        { samples: !isSyncingStore(store) },
      )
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

  /**
   * Reads the listing and the manifest, then the slot files' headers. Headers of files that may
   * have been rewritten (`stale`) are read again.
   */
  const load = useCallback(
    async (store: CardStore, stale: readonly string[] = []) => {
      const gen = generation.current
      try {
        const entries = await listCard(store)
        const manifest = await readManifest(store, entries)
        const cardSets = await readCardSets(store, entries)
        if (gen !== generation.current) return
        const present = new Set(entries.map((entry) => entry.path))
        const rewritten = new Set(stale.map((path) => path.toLowerCase()))
        update((current) => {
          const wav = new Map(
            [...current.wav].filter(
              ([path]) => present.has(path) && !rewritten.has(path.toLowerCase()),
            ),
          )
          return {
            ...current,
            status: 'ready',
            entries,
            wav,
            info: manifest.info,
            manifestText: manifest.text,
            cardSets,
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

  /** Finds the Set this card holds and, given `sets`, makes it active. A failure just finds none. */
  const match = useCallback(
    async (store: CardStore) => {
      const gen = generation.current
      const { cardSets, manifestText } = ref.current
      const matchedSetId = await findMatch(device.sets, cardSets, manifestText, store.label).catch(
        () => null,
      )
      if (gen !== generation.current) return
      update((current) => ({ ...current, matchedSetId }))
      if (matchedSetId !== null) setsRef.current?.select(matchedSetId)
    },
    [device, update],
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
    endSession()
    generation.current++
    zipping.current = null
    update(() => ({ ...closed(), status: 'loading', store }))
    await load(store)
    const opened = ref.current.store === store && ref.current.error?.action !== 'load'
    if (opened) await match(store)
    return opened
  }, [device, endSession, fail, load, match, update])

  const close = useCallback(() => {
    endSession()
    generation.current++
    zipping.current = null
    update(() => closed())
  }, [endSession, update])

  const openDevice = useCallback(async () => {
    const previous = ref.current
    update((current) => ({ ...current, status: 'opening', error: null }))
    let reached
    try {
      reached = await reachDeviceCard(device)
    } catch (error) {
      update((current) => ({ ...current, status: previous.status }))
      fail('open', error)
      return false
    }
    if (!reached) {
      update((current) => ({
        ...current,
        status: previous.status,
        error: { action: 'open', code: 'device.not-connected' },
      }))
      return false
    }
    const { handle, session, store } = reached
    endSession()
    sessionRef.current = handle
    generation.current++
    zipping.current = null
    const gen = generation.current
    update(() => ({ ...closed(), status: 'loading', store }))
    // The cable came out, or the unit was switched off: nothing on it can be reached now.
    session.on((event) => {
      if (gen !== generation.current) return
      // The MD-7 wrote its card itself (a kit edit, a mic take), so read it again. A write of
      // our own ends by reading it anyway.
      if (event.type === 'cardChanged') {
        if (ref.current.busy === null) void load(store, [event.path])
        return
      }
      if (event.type !== 'disconnected') return
      endSession()
      generation.current++
      update(() => ({ ...closed(), error: { action: 'open', code: 'device.disconnected' } }))
    })
    await load(store)
    const opened = ref.current.store === store && ref.current.error?.action !== 'load'
    if (opened) await match(store)
    return opened
  }, [device, endSession, fail, load, match, update])

  const cancel = useCallback(() => stopRef.current?.abort(), [])

  const rescan = useCallback(async () => {
    const { store } = ref.current
    if (!store) return
    await load(store)
  }, [load])

  /** Says the card is busy, for an action asked for while another runs. */
  const refuseBusy = useCallback(
    (action: CardAction) =>
      update((current) => ({ ...current, error: { action, code: 'card.busy' } })),
    [update],
  )

  const plan = useCallback(
    async (set: SetRecord, options: { activate?: boolean } = {}): Promise<SetPlan | null> => {
      const { store, busy } = ref.current
      if (!store) return null
      if (busy) {
        refuseBusy('plan')
        return null
      }
      const gen = generation.current
      update((current) => ({ ...current, busy: 'planning', error: null }))
      try {
        const card = await readCardState(store)
        const applied = await findApplied(device.sets, card.manifestText, store.label)
        const result = await planApply(set, card, device.library, { ...options, current: applied })
        if (gen !== generation.current) return null
        update((current) => ({ ...current, busy: null }))
        return { ...result, setId: set.id, cardLabel: store.label }
      } catch (error) {
        if (gen !== generation.current) return null
        update((current) => ({ ...current, busy: null }))
        fail('plan', error)
        return null
      }
    },
    [device, fail, refuseBusy, update],
  )

  /**
   * Writes `planned` to the card after backing it up, showing progress. Resolves false, with the
   * card listed afresh and the error set, when it stops.
   */
  const writeCard = useCallback(
    async (
      action: 'apply' | 'activate',
      store: CardStore,
      planned: () => Promise<CardWrites>,
      options: ApplyOptions,
    ): Promise<CardWrites | null> => {
      const { manifestText, backup } = ref.current
      const gen = generation.current
      update((current) => ({ ...current, busy: 'applying', progress: null, error: null }))
      const done = (change: Partial<Core> = {}) =>
        update((current) => ({ ...current, busy: null, progress: null, ...change }))
      try {
        await backUpFirst()
      } catch (error) {
        if (gen !== generation.current) return null
        done()
        fail('backup', error)
        return null
      }
      if (gen !== generation.current) return null
      let taken = backup
      let writes: CardWrites | undefined
      try {
        writes = await planned()
        const chosen = writes
        // `''` is a manifest too large to read: no text to undo to, and the backup zip holds it.
        if (!taken && manifestText) {
          taken = { cardLabel: store.label, takenAt: Date.now(), manifestText }
          await device.snapshots.add(taken)
        }
        const show = (progress: ApplyProgress) => {
          if (gen === generation.current) update((current) => ({ ...current, progress }))
        }
        const run = (onProgress: (progress: ApplyProgress) => void) =>
          applyPlan(
            store,
            chosen,
            (sampleId) => device.library.readMd7(sampleId),
            options,
            onProgress,
          )
        if (isSyncingStore(store)) {
          // Over USB a file takes seconds, so progress also counts the bytes of the file in flight,
          // and the MD-7 gets one sync, and one reload, for the whole apply.
          const stop = new AbortController()
          stopRef.current = stop
          const { writes: files, totalBytes } = chosen
          let finished = 0
          let sent = 0
          try {
            await store.sync(
              () =>
                run((progress) => {
                  finished++
                  sent = progress.done
                  show(progress)
                }),
              {
                signal: stop.signal,
                onProgress: (bytes) =>
                  show({
                    done: Math.min(sent + bytes, totalBytes),
                    total: totalBytes,
                    path: files[Math.min(finished, files.length - 1)]?.path ?? '',
                  }),
              },
            )
          } finally {
            stopRef.current = null
          }
        } else {
          await run(show)
        }
      } catch (error) {
        const path = error instanceof SetSyncError ? error.path : undefined
        const step = error instanceof SetSyncError ? error.step : undefined
        const failure: CardError = {
          action,
          code: toDeviceErrorCode(error),
          ...(path && { path }),
          ...(step && { step }),
        }
        if (gen !== generation.current) {
          // The cable came out mid-write, which closed the card. Say what that did to the write.
          if (ref.current.error?.code === 'device.disconnected') {
            update((current) => ({ ...current, error: failure }))
          }
          return null
        }
        done({ backup: taken ?? ref.current.backup })
        // Some files may have been written: show the card as it now is, then why it stopped.
        await load(
          store,
          writes?.writes.map((write) => write.path),
        )
        if (gen === generation.current) update((current) => ({ ...current, error: failure }))
        return null
      }
      if (gen === generation.current) update((current) => ({ ...current, backup: taken }))
      return writes
    },
    [backUpFirst, device, fail, load, update],
  )

  /** Ends a successful write: the card is listed afresh and no longer busy. */
  const finishWrite = useCallback(
    async (store: CardStore, writes: CardWrites, matchedSetId: SetId | null) => {
      // Still busy while the card is listed again, which takes a while over USB: the dialog must
      // not look idle, or Apply could be pressed twice.
      update((current) => ({
        ...current,
        ...(matchedSetId !== null && { matchedSetId }),
      }))
      try {
        await load(
          store,
          writes.writes.map((write) => write.path),
        )
      } finally {
        update((current) => ({ ...current, busy: null, progress: null }))
      }
    },
    [load, update],
  )

  const apply = useCallback(
    async (planned: SetPlan, options: ApplyOptions) => {
      const { store, busy } = ref.current
      if (!store) return false
      if (busy) {
        refuseBusy('apply')
        return false
      }
      if (store.label !== planned.cardLabel) {
        update((current) => ({ ...current, error: { action: 'apply', code: 'card.changed' } }))
        return false
      }
      const gen = generation.current
      if (!(await writeCard('apply', store, async () => planned, options))) return false
      // The card holds the Set now: record it, and keep the hashes the plan worked out.
      let recorded = false
      try {
        const set = await device.sets.get(planned.setId)
        if (set) {
          const at = Date.now()
          // Samples the card keeps elsewhere in its pool move the Set's paths to match. A later
          // `updatedAt` makes `useSet` drop the edits it layered over the old ones.
          const moved = Object.keys(planned.renames).length > 0
          await device.sets.put({
            ...set,
            ...(moved && {
              ...renameSetPaths(set, planned.renames),
              updatedAt: Math.max(at, set.updatedAt + 1),
            }),
            applied: { cardLabel: store.label, at, manifestHash: planned.manifestHash },
          })
          recorded = true
        }
      } catch {
        // The card is written; only the record of it is missing, so the next plan shows drift.
      }
      // Slot favourites are kept by card path, so they follow a sample the card keeps elsewhere.
      try {
        const starred = new Set(await device.sampleFavourites.all())
        for (const [from, to] of Object.entries(planned.renames)) {
          if (starred.has(from)) await device.sampleFavourites.set(to, true)
        }
      } catch {
        // Only the stars are lost.
      }
      for (const [sampleId, hash] of Object.entries(planned.filledHashes)) {
        await device.library.fillMd7Hash(sampleId, hash).catch(() => undefined)
      }
      if (gen !== generation.current) return true
      await finishWrite(store, planned, recorded && planned.activate ? planned.setId : null)
      return true
    },
    [device, finishWrite, refuseBusy, update, writeCard],
  )

  const activate = useCallback(
    async (id: SetId) => {
      const { store, busy } = ref.current
      if (!store) return false
      if (busy) {
        refuseBusy('activate')
        return false
      }
      const gen = generation.current
      const writes = await writeCard(
        'activate',
        store,
        async () => {
          // Read afresh, so edits made on the card since it was listed are kept.
          const card = await readCardState(store)
          const applied = await findApplied(device.sets, card.manifestText, store.label)
          const planned = planActivate(card, id, applied)
          if (!planned) throw new CardStoreError('not-found', setFilePath(id))
          return planned
        },
        { removeUnused: false },
      )
      if (!writes) return false
      if (gen === generation.current) await finishWrite(store, writes, id)
      return true
    },
    [device, finishWrite, refuseBusy, writeCard],
  )

  const importAsSet = useCallback(
    async (name?: string): Promise<ImportedSet | null> => {
      const { store, busy } = ref.current
      if (!store) return null
      if (busy) {
        refuseBusy('import')
        return null
      }
      const gen = generation.current
      update((current) => ({ ...current, busy: 'importing', error: null }))
      try {
        const card = await readCardState(store)
        const { info } = parseLoadInfo(card.manifestText ?? '')
        const manifest = card.manifestText === undefined ? emptyLoadInfo() : info
        // A set the card lists and this browser lacks keeps its id and name, so the card goes on
        // knowing it as the same set.
        const active = activeOnCard(card.cardSets, card.manifestText)
        const listed = card.cardSets.sets.find((set) => set.id === active.id)
        const unknown = listed && !(await device.sets.get(listed.id)) ? listed : undefined
        const { set, issues } = await importCard(store, card.entries, manifest, device.library, {
          known: await librarySamples(store, device.library),
          ...(unknown && { id: unknown.id, name: unknown.name }),
          ...(name !== undefined && { name }),
        })
        // The card holds exactly this Set, so reopening it selects the Set.
        const imported: SetRecord =
          card.manifestText === undefined
            ? set
            : {
                ...set,
                applied: {
                  cardLabel: store.label,
                  at: set.createdAt,
                  manifestHash: await sha256Hex(card.manifestText),
                },
              }
        const link = setsRef.current
        if (link) {
          if (!(await link.add(imported))) throw new Error('The Set could not be saved')
        } else {
          await device.sets.put(imported)
        }
        if (gen === generation.current) {
          update((current) => ({ ...current, busy: null, matchedSetId: imported.id }))
        }
        return { setId: imported.id, issues }
      } catch (error) {
        if (gen !== generation.current) return null
        update((current) => ({ ...current, busy: null }))
        fail('import', error)
        return null
      }
    },
    [device, fail, refuseBusy, update],
  )

  const updateFromCard = useCallback(
    async (id: SetId): Promise<ImportedSet | null> => {
      const { store, busy } = ref.current
      if (!store) return null
      if (busy) {
        refuseBusy('import')
        return null
      }
      const gen = generation.current
      update((current) => ({ ...current, busy: 'importing', error: null }))
      try {
        const card = await readCardState(store)
        const set = await device.sets.get(id)
        // An unreadable manifest would empty the Set.
        const info = card.manifestText === undefined ? null : readCardManifest(card.manifestText)
        if (!set || !info || card.manifestText === undefined) {
          throw new CardStoreError('not-found', MANIFEST_PATH)
        }
        const known = knownSamples(store, set.files, device.library)
        const imported = await importCard(store, card.entries, info, device.library, { known })
        const at = Math.max(Date.now(), set.updatedAt + 1)
        await device.sets.put({
          ...set,
          info: imported.set.info,
          files: imported.set.files,
          updatedAt: at,
          applied: {
            cardLabel: store.label,
            at,
            manifestHash: await sha256Hex(serialiseLoadInfo(info)),
          },
        })
        if (gen === generation.current) {
          update((current) => ({ ...current, busy: null, matchedSetId: id }))
        }
        return { setId: id, issues: imported.issues }
      } catch (error) {
        if (gen !== generation.current) return null
        update((current) => ({ ...current, busy: null }))
        fail('import', error)
        return null
      }
    },
    [device, fail, refuseBusy, update],
  )

  const readPatches = useCallback(async (): Promise<CardPatches | null> => {
    const { store, entries } = ref.current
    if (!store) return null
    const gen = generation.current
    try {
      const size = entries.find((entry) => entry.path.toLowerCase() === PATCHES_PATH)?.size ?? 0
      // Too big for the MD-7 to read, so not one this app wrote.
      if (size > PATCHES_MAX_BYTES) return { patches: new Map(), foreign: true }
      if (!(await store.exists(PATCHES_PATH))) return { patches: new Map(), foreign: false }
      return parseCardPatches(decoder.decode(await store.read(PATCHES_PATH)))
    } catch (error) {
      if (gen === generation.current) fail('patches', error, PATCHES_PATH)
      return null
    }
  }, [fail])

  const savePatches = useCallback(
    async (patches: readonly EditedPatch[]) => {
      const { store, busy } = ref.current
      if (!store) return false
      if (busy) {
        refuseBusy('patches')
        return false
      }
      const gen = generation.current
      update((current) => ({ ...current, busy: 'applying', progress: null, error: null }))
      const save = () => saveManifest(store, serialiseCardPatches(patches), PATCHES_PATH)
      try {
        // One sync over USB, so the MD-7 reloads once, with the finished file.
        await (isSyncingStore(store) ? store.sync(save) : save())
      } catch (error) {
        if (gen === generation.current) {
          update((current) => ({ ...current, busy: null }))
          fail('patches', error, PATCHES_PATH)
        }
        return false
      }
      if (gen !== generation.current) return true
      try {
        await load(store)
      } finally {
        if (gen === generation.current) update((current) => ({ ...current, busy: null }))
      }
      return true
    },
    [fail, load, refuseBusy, update],
  )

  const savePatchEdits = useCallback<CardActions['savePatchEdits']>(
    async (changes, { folder = false, replace = false } = {}) => {
      const { store: openStore, status, busy } = ref.current
      if (busy || status === 'opening' || status === 'loading') {
        return { status: 'failed', code: 'card.busy' }
      }
      const gen = generation.current
      update((current) => ({ ...current, busy: 'applying', progress: null, error: null }))
      let handle: Md7Handle | null = null
      try {
        let store = openStore && isSyncingStore(openStore) !== folder ? openStore : null
        if (!store) {
          const reached = folder ? null : await reachDeviceCard(device)
          if (!reached) {
            return { status: 'failed', code: folder ? 'card.changed' : 'device.not-connected' }
          }
          handle = reached.handle
          store = reached.store
        }
        // Saved there, they'd be ignored.
        if (isSyncingStore(store) && !store.playsPatches) {
          return { status: 'failed', code: 'device.not-supported' }
        }
        if (!store.writable) return { status: 'failed', code: 'card.read-only' }
        const target = store
        const file = findFile(await target.list(), PATCHES_PATH)
        const merged = mergeCardPatches(await readPatchesFile(target, file), changes, { replace })
        const { text, conflicts, foreign } = merged
        if (text !== null) {
          const size = new TextEncoder().encode(text).length
          if (size > PATCHES_MAX_BYTES) throw new CardStoreError('quota', PATCHES_PATH)
          const path = file?.path ?? PATCHES_PATH
          const save = () => saveManifest(target, text, path)
          // One sync over USB, so the MD-7 reloads once, with the finished file.
          await (isSyncingStore(target) ? target.sync(save) : save())
          // An open card's listing takes long to read again over USB, and only this has changed.
          if (ref.current.store === target) {
            update((current) => ({
              ...current,
              entries: [
                ...current.entries.filter((entry) => entry.path !== path),
                { path, kind: 'file', size },
              ],
            }))
          }
        }
        return { status: 'done', conflicts, foreign: foreign && !replace }
      } catch (error) {
        return { status: 'failed', code: toDeviceErrorCode(error) }
      } finally {
        handle?.release()
        if (gen === generation.current) update((current) => ({ ...current, busy: null }))
      }
    },
    [device, update],
  )

  const removeStaleTemp = useCallback(async () => {
    const { store, entries } = ref.current
    if (!store) return false
    const temp = findFile(entries, MANIFEST_TMP_PATH)?.path ?? MANIFEST_TMP_PATH
    try {
      await backUpFirst()
    } catch (error) {
      fail('backup', error)
      return false
    }
    try {
      await store.remove(temp)
    } catch (error) {
      fail('remove', error, temp)
      return false
    }
    update((current) => ({
      ...current,
      entries: current.entries.filter((entry) => entry.path !== temp),
    }))
    return true
  }, [backUpFirst, fail, update])

  const fileSource = useCallback((path: string): ImportSource | null => {
    const { store } = ref.current
    if (!store) return null
    return {
      name: baseName(path),
      arrayBuffer: async () => (await store.read(path)).slice().buffer,
    }
  }, [])

  const clearError = useCallback(() => update((current) => ({ ...current, error: null })), [update])

  const issues = useMemo(() => {
    if (core.status !== 'ready') return []
    return [...core.parseIssues, ...validate(core.info, core.entries, core.wav)]
  }, [core.status, core.info, core.entries, core.wav, core.parseIssues])

  const activeSet = useMemo(
    () => activeOnCard(core.cardSets, core.manifestText ?? undefined),
    [core.cardSets, core.manifestText],
  )

  const state: CardState = {
    status: core.status,
    store: core.store,
    viaDevice: core.store !== null && isSyncingStore(core.store),
    playsPatches: core.store && isSyncingStore(core.store) ? core.store.playsPatches : null,
    label: core.store?.label ?? null,
    writable: core.store?.writable ?? false,
    entries: core.entries,
    info: core.info,
    manifestText: core.manifestText,
    cardSets: core.cardSets,
    activeSet,
    wav: core.wav,
    probing: core.probing,
    issues,
    busy: core.busy,
    progress: core.progress,
    matchedSetId: core.matchedSetId,
    backup: core.backup,
    backupZip: core.backupZip,
    error: core.error,
  }
  const actions = useMemo<CardActions>(
    () => ({
      open,
      openDevice,
      cancel,
      close,
      rescan,
      probe,
      plan,
      apply,
      activate,
      importAsSet,
      updateFromCard,
      readPatches,
      savePatches,
      savePatchEdits,
      removeStaleTemp,
      fileSource,
      clearError,
    }),
    [
      open,
      openDevice,
      cancel,
      close,
      rescan,
      probe,
      plan,
      apply,
      activate,
      importAsSet,
      updateFromCard,
      readPatches,
      savePatches,
      savePatchEdits,
      removeStaleTemp,
      fileSource,
      clearError,
    ],
  )
  return { state, actions }
}

export type CardController = ReturnType<typeof useCard>
