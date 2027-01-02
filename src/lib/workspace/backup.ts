/**
 * Backs up everything the editor keeps in the browser to one file, and restores it
 * (docs/plan/workspace-backup.md). A restore only adds: nothing already here is deleted or
 * overwritten, but for the example Set of a first visit that nobody has touched.
 *
 * It works on the database and OPFS themselves rather than through the stores, so a restore can add
 * every record in one transaction. The stores aren't told, so the page reloads afterwards.
 */
import { parseLoadInfo } from '@/lib/card/parse'
import { STARTER_FOLDER, uniqueSetName } from '@/lib/sets/set-names'
import type { SetId, SetRecord } from '@/lib/sets/types'
import { readWavInfo } from '@/lib/wav/read'
import type { WavInfo } from '@/lib/wav/types'
import { BACKUP_LIMITS, BackupError, type BackupLimits } from './backup-errors'
import {
  audioHash,
  audioPath,
  parseWorkspace,
  serialiseWorkspace,
  WORKSPACE_PATH,
  type BackupSample,
  type WorkspaceContent,
} from './backup-format'
import { tagKeysOf, workspaceDb, type SampleRecord, type SetRow, type WorkspaceDb } from './db'
import { toWorkspaceError, WorkspaceError } from './errors'
import { copyMusic } from './music'
import { OpfsBlobStore, type RootProvider } from './opfs-blobs'
import { MD7_FILE } from './sample-library'
import {
  defaultStorage,
  normaliseTags,
  originalExtension,
  sha256Hex,
  storageUsage,
  type StorageManagerLike,
} from './samples-shared'
import { toSetRow } from './set-store'
import { listStoredZip, readStoredEntry, StoredZipWriter, type StoredEntry } from './stored-zip'

/** Told how far along it is, from 0 to 1. */
export type BackupProgress = (done: number) => void

export interface BackupFile {
  file: Blob
  /** The file name to save it under. */
  name: string
  /** The names of samples left out because their audio is gone from the browser or damaged. */
  leftOut: string[]
}

/** A backup that has been read and checked, but for its audio, with nothing changed yet. */
export interface OpenBackup {
  createdAt: number
  samples: number
  sets: number
  /** Patches with a favourite, a tag, a name of the user's or an edit. */
  patches: number
  /**
   * Adds what it holds. Resolves the Set to make active, or null to leave that alone. If it fails,
   * the workspace is as it was.
   */
  restore(onProgress?: BackupProgress): Promise<SetId | null>
}

/** Everything the editor keeps, to and from one file. Failures are `BackupError`s or `WorkspaceError`s. */
export interface WorkspaceBackup {
  /** `activeSet` is the Set being worked on, which the workspace itself doesn't record. */
  create(activeSet: SetId | null, onProgress?: BackupProgress): Promise<BackupFile>
  open(file: Blob): Promise<OpenBackup>
}

const STORES = [
  'samples',
  'sets',
  'setVersions',
  'patchMeta',
  'sampleFavourites',
  'cardSnapshots',
] as const

const LOCK = 'md7-editor.restore'

interface Merged {
  activeSet: SetId | null
  /** Samples of the example kit whose records went, and whose audio still has to. */
  dropped: string[]
}

export interface LocalWorkspaceBackupOptions {
  /** For tests; see `workspaceDb`. */
  db?: Promise<WorkspaceDb>
  /** The OPFS root. Defaults to `navigator.storage.getDirectory()`. */
  root?: RootProvider
  /** Defaults to `navigator.storage`. */
  storage?: StorageManagerLike
  /** Defaults to `navigator.locks`; without it, two tabs can restore at once. */
  locks?: Pick<LockManager, 'request'>
  now?: () => number
  limits?: BackupLimits
}

/** Keeps a `BackupError`, and turns anything else into a `WorkspaceError`. */
async function reported<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw error instanceof BackupError ? error : toWorkspaceError(error)
  }
}

/** The WAV's format, or null when it isn't one. */
function wavInfo(bytes: Uint8Array): WavInfo | null {
  const read = readWavInfo(bytes, bytes.length)
  return read.status === 'ok' ? read.info : null
}

/** What a Set holds, as text that's the same for equal Sets, whatever order their fields are in. */
const contentOf = ({ info, files }: Pick<SetRecord, 'info' | 'files'>) =>
  JSON.stringify([
    parseLoadInfo(JSON.stringify(info)).info,
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ])

/** True for a sample as the example kit adds it: not renamed, tagged or given a role, tempo or key. */
const untouchedSample = (sample: SampleRecord) =>
  `${sample.name}.wav` === sample.source.fileName &&
  sample.tags.length === 0 &&
  !sample.role &&
  !sample.music

export class LocalWorkspaceBackup implements WorkspaceBackup {
  readonly #db: () => Promise<WorkspaceDb>
  readonly #blobs: OpfsBlobStore
  readonly #storage: StorageManagerLike | undefined
  readonly #locks: Pick<LockManager, 'request'> | undefined
  readonly #now: () => number
  readonly #limits: BackupLimits

  constructor(options: LocalWorkspaceBackupOptions = {}) {
    this.#db = workspaceDb(options.db)
    this.#blobs = new OpfsBlobStore(options.root)
    this.#storage = 'storage' in options ? options.storage : defaultStorage()
    this.#locks =
      'locks' in options ? options.locks : (globalThis.navigator?.locks as LockManager | undefined)
    this.#now = options.now ?? Date.now
    this.#limits = options.limits ?? BACKUP_LIMITS
  }

  create(activeSet: SetId | null, onProgress?: BackupProgress): Promise<BackupFile> {
    return reported(async () => {
      const tx = (await this.#db()).transaction(STORES)
      const [records, rows, setVersions, patches, sampleFavourites, snapshots] = await Promise.all([
        tx.objectStore('samples').getAll(),
        tx.objectStore('sets').getAll(),
        tx.objectStore('setVersions').getAll(),
        tx.objectStore('patchMeta').getAll(),
        tx.objectStore('sampleFavourites').getAllKeys(),
        tx.objectStore('cardSnapshots').getAll(),
      ])

      const zip = new StoredZipWriter()
      const stored = new Set<string>()
      const samples: BackupSample[] = []
      const leftOut: string[] = []
      for (const [index, record] of records.entries()) {
        const audio = await this.#readSample(record)
        if (!audio) leftOut.push(record.name)
        else {
          const { sample, files } = audio
          for (const { hash, extension, bytes } of files) {
            if (stored.has(hash)) continue
            stored.add(hash)
            zip.add(audioPath(hash, extension), bytes)
          }
          samples.push(sample)
        }
        onProgress?.((index + 1) / records.length)
      }

      const content: WorkspaceContent = {
        createdAt: this.#now(),
        samples,
        sets: rows.map(({ id, name, createdAt, updatedAt, info, files, origin, applied }) => ({
          id,
          name,
          createdAt,
          updatedAt,
          info,
          files,
          origin,
          ...(applied && { applied }),
        })),
        setVersions,
        // What was saved to a card is this browser's own record, so it stays behind.
        patches: patches
          .filter(
            (item) => item.favourite || item.tags.length > 0 || item.name || item.juno || item.dx7,
          )
          .map(({ index, favourite, tags, name, juno, dx7 }) => ({
            index,
            favourite,
            tags,
            ...(name && { name }),
            ...(juno && { juno }),
            ...(dx7 && { dx7 }),
          })),
        sampleFavourites,
        cardSnapshots: snapshots.map(({ cardLabel, takenAt, manifestText }) => ({
          cardLabel,
          takenAt,
          manifestText,
        })),
        activeSet: rows.some((row) => row.id === activeSet) ? activeSet : null,
      }
      const text = serialiseWorkspace(content)
      const bytes = new TextEncoder().encode(text)
      if (bytes.byteLength > this.#limits.workspaceBytes || stored.size >= this.#limits.entries) {
        throw new BackupError('too-large')
      }
      // Never hand over a file that a restore would refuse.
      try {
        parseWorkspace(text)
      } catch (error) {
        throw new WorkspaceError('unknown', { cause: error })
      }
      zip.add(WORKSPACE_PATH, bytes)
      return {
        file: zip.finish(),
        name: workspaceBackupName(new Date(content.createdAt)),
        leftOut,
      }
    })
  }

  /** A sample's record and audio for a backup, or null when its audio is gone or damaged. */
  async #readSample(record: SampleRecord) {
    let original: Uint8Array
    let md7: Uint8Array
    try {
      original = await this.#blobs.read(record.id, record.files.original)
      md7 = await this.#blobs.read(record.id, record.files.md7)
    } catch (error) {
      if (error instanceof WorkspaceError && error.code === 'not-found') return null
      throw error
    }
    const hashes = { original: await sha256Hex(original), md7: await sha256Hex(md7) }
    const sound =
      record.id === (record.derivedFrom ? hashes.md7 : hashes.original) &&
      wavInfo(md7) !== null &&
      Math.max(original.byteLength, md7.byteLength) <= this.#limits.audioBytes
    if (!sound) return null
    const { id, name, source, tags, role, music, addedAt, derivedFrom } = record
    const sample: BackupSample = {
      id,
      name,
      fileName: source.fileName,
      ...(source.mimeType === undefined ? {} : { mimeType: source.mimeType }),
      ...hashes,
      tags,
      ...(role && { role }),
      ...copyMusic(music),
      addedAt,
      ...(derivedFrom && { derivedFrom }),
    }
    return {
      sample,
      files: [
        { hash: hashes.original, extension: originalExtension(source.fileName), bytes: original },
        { hash: hashes.md7, extension: 'wav', bytes: md7 },
      ],
    }
  }

  open(file: Blob): Promise<OpenBackup> {
    return reported(async () => {
      const entries = await listStoredZip(file, this.#limits)
      const workspace = entries.get(WORKSPACE_PATH)
      if (!workspace) throw new BackupError('not-a-backup', 'no workspace.json')
      if ([...entries.values()].some((entry) => !entry.stored)) throw new BackupError('repacked')
      if (workspace.bytes > this.#limits.workspaceBytes) throw new BackupError('too-large')
      const content = parseWorkspace(
        new TextDecoder().decode(await readStoredEntry(file, workspace)),
      )

      const audio = new Map<string, StoredEntry>()
      for (const [path, entry] of entries) {
        const hash = audioHash(path)
        if (hash !== null) audio.set(hash, entry)
      }
      for (const { original, md7 } of content.samples) {
        for (const hash of [original, md7]) {
          const entry = audio.get(hash)
          if (!entry) throw new BackupError('damaged', 'missing audio')
          if (entry.bytes > this.#limits.audioBytes) throw new BackupError('too-large')
        }
      }
      await this.#checkSpace(content, audio)
      return {
        createdAt: content.createdAt,
        samples: content.samples.length,
        sets: content.sets.length,
        patches: content.patches.length,
        restore: (onProgress) =>
          reported(() => this.#locked(() => this.#restore(file, content, audio, onProgress))),
      }
    })
  }

  /** Refuses a backup whose new samples wouldn't fit, where the browser says how much it allows. */
  async #checkSpace(content: WorkspaceContent, audio: ReadonlyMap<string, StoredEntry>) {
    const known = new Set(await (await this.#db()).getAllKeys('samples'))
    let needed = 0
    for (const { id, original, md7 } of content.samples) {
      if (!known.has(id)) needed += audio.get(original)!.bytes + audio.get(md7)!.bytes
    }
    const { used, quota } = await storageUsage(this.#storage)
    if (quota > 0 && used + needed > quota) throw new BackupError('no-space')
  }

  /** Runs `restore` while no other tab is restoring. */
  async #locked<T>(restore: () => Promise<T>): Promise<T> {
    if (!this.#locks) return restore()
    return this.#locks.request(LOCK, { ifAvailable: true }, (lock) => {
      if (!lock) throw new BackupError('busy')
      return restore()
    }) as Promise<T>
  }

  async #restore(
    file: Blob,
    content: WorkspaceContent,
    audio: ReadonlyMap<string, StoredEntry>,
    onProgress?: BackupProgress,
  ): Promise<SetId | null> {
    const db = await this.#db()
    const known = new Set(await db.getAllKeys('samples'))
    const fresh = content.samples.filter((sample) => !known.has(sample.id))
    const read = async (hash: string) => {
      const bytes = await readStoredEntry(file, audio.get(hash)!)
      if ((await sha256Hex(bytes)) !== hash) throw new BackupError('damaged', 'changed audio')
      return bytes
    }

    // Audio first, which nothing points at until the records are in. Then every record at once.
    const written: string[] = []
    let result: Merged
    try {
      const records = new Map<string, SampleRecord>()
      for (const [index, sample] of fresh.entries()) {
        const original = await read(sample.original)
        const md7 = sample.md7 === sample.original ? original : await read(sample.md7)
        const md7Info = wavInfo(md7)
        if (!md7Info) throw new BackupError('damaged', 'an MD-7 copy that is not a WAV')
        const originalName = `original.${originalExtension(sample.fileName)}`
        written.push(sample.id)
        await this.#blobs.write(sample.id, { [originalName]: original, [MD7_FILE]: md7 })
        const { id, name, tags, role, music, addedAt, derivedFrom } = sample
        records.set(id, {
          id,
          name,
          source: {
            fileName: sample.fileName,
            info: wavInfo(original),
            ...(sample.mimeType === undefined ? {} : { mimeType: sample.mimeType }),
          },
          md7: { info: md7Info, bytes: md7.byteLength, sha256: sample.md7 },
          tags,
          ...(role && { role }),
          ...copyMusic(music),
          addedAt,
          ...(derivedFrom && { derivedFrom }),
          files: { original: originalName, md7: MD7_FILE },
          tagKeys: tagKeysOf(tags),
        })
        onProgress?.((index + 1) / fresh.length)
      }
      result = await this.#merge(db, content, records)
    } catch (error) {
      await this.#discard(db, written)
      throw error
    }
    // The example kit's own samples: their records are gone, so a failure here only wastes space.
    for (const id of result.dropped) await this.#blobs.remove(id).catch(() => undefined)
    return result.activeSet
  }

  /** Removes audio written for a restore that failed, but for any another tab has since added. */
  async #discard(db: WorkspaceDb, written: readonly string[]) {
    try {
      const kept = new Set(await db.getAllKeys('samples'))
      for (const id of written) if (!kept.has(id)) await this.#blobs.remove(id)
    } catch {
      // What's left is audio no record points at. Restoring again writes over it.
    }
  }

  /** Adds every record in one transaction, so either all of it is there afterwards or none is. */
  async #merge(
    db: WorkspaceDb,
    content: WorkspaceContent,
    records: ReadonlyMap<string, SampleRecord>,
  ): Promise<Merged> {
    // Hashing isn't a database request, and waiting for it would end the transaction.
    const snapshots = await Promise.all(
      content.cardSnapshots.map(async (snapshot) => ({
        ...snapshot,
        manifestHash: await sha256Hex(snapshot.manifestText),
      })),
    )
    const tx = db.transaction(STORES, 'readwrite')
    const samples = tx.objectStore('samples')
    const sets = tx.objectStore('sets')
    const versions = tx.objectStore('setVersions')
    const patches = tx.objectStore('patchMeta')
    const favourites = tx.objectStore('sampleFavourites')
    const cards = tx.objectStore('cardSnapshots')

    /** `examples` are samples only the example kit used, which take the backup's details whole. */
    const mergeSamples = async (examples: ReadonlySet<string>) => {
      for (const sample of content.samples) {
        const here = await samples.get(sample.id)
        if (here && examples.has(sample.id)) {
          const { name, fileName, mimeType, tags, role, music, addedAt } = sample
          await samples.put({
            ...here,
            name,
            source: {
              fileName,
              info: here.source.info,
              ...(mimeType === undefined ? {} : { mimeType }),
            },
            tags,
            tagKeys: tagKeysOf(tags),
            ...(role && { role }),
            ...copyMusic(music),
            addedAt,
          })
        } else if (here) {
          const tags = normaliseTags([...here.tags, ...sample.tags])
          const role = here.role ?? sample.role
          await samples.put({
            ...here,
            tags,
            tagKeys: tagKeysOf(tags),
            ...(role && { role }),
            ...copyMusic({ ...sample.music, ...here.music }),
          })
        } else {
          const record = records.get(sample.id)
          // Deleted in another tab since the restore began, so its audio wasn't read.
          if (!record) throw new WorkspaceError('conflict')
          await samples.put(record)
        }
      }
    }

    /**
     * Removes the example Set of a first visit if nobody has touched it, with its samples, or gives
     * back as `examples` those the backup has too.
     */
    const dropStarter = async (here: readonly SetRow[]) => {
      const ids = new Set(content.sets.map((set) => set.id))
      const starters: SetRow[] = []
      for (const row of here) {
        const paths = Object.keys(row.files)
        const untouched =
          !ids.has(row.id) &&
          row.origin.kind === 'new' &&
          row.createdAt === row.updatedAt &&
          !row.applied &&
          paths.length > 0 &&
          paths.every((path) => path.startsWith(STARTER_FOLDER)) &&
          (await versions.index('bySet').count(row.id)) === 1
        if (untouched) starters.push(row)
      }
      const left = here.filter((row) => !starters.includes(row))
      const samplesOf = (holders: readonly Pick<SetRecord, 'files'>[]) =>
        holders.flatMap(({ files }) => Object.values(files))
      const gone = new Set(starters.map((row) => row.id))
      const kept = (await versions.getAll()).filter((version) => !gone.has(version.setId))
      const usedHere = new Set(samplesOf([...left, ...kept]))
      const wanted = new Set([
        ...content.samples.map((sample) => sample.id),
        ...samplesOf([...content.sets, ...content.setVersions]),
      ])
      const examples = new Set<string>()
      const dropped: string[] = []
      for (const row of starters) {
        await sets.delete(row.id)
        for (const key of await versions.index('bySet').getAllKeys(row.id)) {
          await versions.delete(key)
        }
        for (const id of row.sampleIds) {
          const sample = usedHere.has(id) ? undefined : await samples.get(id)
          if (!sample || !untouchedSample(sample)) continue
          if (wanted.has(id)) examples.add(id)
          else {
            await samples.delete(id)
            dropped.push(id)
          }
        }
      }
      return { left, examples, dropped }
    }

    const mergeSets = async (here: readonly SetRow[]) => {
      const taken = here.map((row) => row.name)
      for (const set of content.sets) {
        const same = here.find((row) => row.id === set.id)
        const equal = (row: SetRow) => contentOf(row) === contentOf(set)
        if (same && same.name === set.name && equal(same)) continue
        // A copy kept by an earlier restore of the same backup.
        const copied = (row: SetRow) =>
          row.createdAt === set.createdAt && row.updatedAt === set.updatedAt && equal(row)
        if (same && here.some((row) => row.id !== set.id && copied(row))) continue

        const id = same ? crypto.randomUUID() : set.id
        const name = uniqueSetName(set.name, taken)
        if (name !== set.name) taken.push(name)
        await sets.put(toSetRow({ ...set, id, name }, 1))
        for (const version of content.setVersions) {
          if (version.setId === set.id) await versions.put({ ...version, setId: id })
        }
      }
    }

    const mergePatches = async () => {
      for (const patch of content.patches) {
        const here = await patches.get(patch.index)
        const name = here?.name ?? patch.name
        const juno = here?.juno ?? patch.juno
        const dx7 = here?.dx7 ?? patch.dx7
        await patches.put({
          index: patch.index,
          favourite: patch.favourite || (here?.favourite ?? false),
          tags: normaliseTags([...(here?.tags ?? []), ...patch.tags]),
          ...(name && { name }),
          ...(juno && { juno }),
          ...(dx7 && { dx7 }),
          ...(here?.saved && { saved: here.saved }),
        })
      }
    }

    try {
      const here = await sets.getAll()
      const { left, examples, dropped } =
        content.sets.length > 0
          ? await dropStarter(here)
          : { left: here, examples: new Set<string>(), dropped: [] }
      await mergeSamples(examples)
      await mergeSets(left)
      await mergePatches()
      for (const file of content.sampleFavourites) await favourites.put({ file })
      for (const snapshot of snapshots) {
        const seen = await cards.get([snapshot.cardLabel, snapshot.manifestHash])
        if (!seen || seen.takenAt < snapshot.takenAt) await cards.put(snapshot)
      }
      await tx.done
      return { activeSet: left.length === 0 ? content.activeSet : null, dropped }
    } catch (error) {
      try {
        tx.abort()
      } catch {
        // The failure already ended it.
      }
      await tx.done.catch(() => undefined)
      throw error
    }
  }
}

/** `MD7-backup-2026-12-02-1405.zip`, in local time. */
function workspaceBackupName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  const day = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-')
  return `MD7-backup-${day}-${pad(now.getHours())}${pad(now.getMinutes())}.zip`
}
