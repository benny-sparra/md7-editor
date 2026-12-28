/**
 * The sample library: metadata in IndexedDB (`db.ts`), bytes in OPFS (`opfs-blobs.ts`). Samples
 * are keyed by the SHA-256 of the original file, so importing the same file twice reuses it.
 */
import { tagKeysOf, workspaceDb, type SampleRecord, type WorkspaceDb } from './db'
import { WorkspaceError, toWorkspaceError } from './errors'
import { copyMusic } from './music'
import { OpfsBlobStore, type RootProvider } from './opfs-blobs'
import {
  cloneSample,
  compareSamples,
  defaultStorage,
  matchesQuery,
  normaliseTags,
  originalExtension,
  requestStoragePersistence,
  sampleId,
  sha256Hex,
  storageUsage,
  tagKey,
  type StorageManagerLike,
} from './samples-shared'
import type {
  LibrarySample,
  SampleChanges,
  SampleLibrary,
  SampleQuery,
  StorageUsage,
} from './types'

export const MD7_FILE = 'md7.wav'

export interface OpfsIdbSampleLibraryOptions {
  /** For tests; see `workspaceDb`. */
  db?: Promise<WorkspaceDb>
  /** The OPFS root. Defaults to `navigator.storage.getDirectory()`. */
  root?: RootProvider
  /** Defaults to `navigator.storage`. */
  storage?: StorageManagerLike
  now?: () => number
}

const toSample = ({ files: _files, tagKeys: _tagKeys, ...sample }: SampleRecord): LibrarySample =>
  cloneSample(sample)

export class OpfsIdbSampleLibrary implements SampleLibrary {
  readonly #blobs: OpfsBlobStore
  readonly #storage: StorageManagerLike | undefined
  readonly #now: () => number
  readonly #db: () => Promise<WorkspaceDb>

  constructor(options: OpfsIdbSampleLibraryOptions = {}) {
    this.#db = workspaceDb(options.db)
    this.#blobs = new OpfsBlobStore(options.root)
    this.#storage = 'storage' in options ? options.storage : defaultStorage()
    this.#now = options.now ?? Date.now
  }

  async #open(): Promise<WorkspaceDb> {
    try {
      return await this.#db()
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async #record(id: string): Promise<SampleRecord> {
    const record = await (await this.#open()).get('samples', id)
    if (!record) throw new WorkspaceError('not-found')
    return record
  }

  async add(input: Parameters<SampleLibrary['add']>[0]): Promise<LibrarySample> {
    const id = await sampleId(input)
    const db = await this.#open()
    const existing = await db.get('samples', id)
    if (existing) return toSample(existing)

    const originalFile = `original.${originalExtension(input.fileName)}`
    const tags = normaliseTags(input.tags)
    const record: SampleRecord = {
      id,
      name: input.name,
      source: {
        fileName: input.fileName,
        info: input.originalInfo && { ...input.originalInfo },
        ...(input.mimeType === undefined ? {} : { mimeType: input.mimeType }),
      },
      md7: {
        info: { ...input.md7Info },
        bytes: input.md7.byteLength,
        sha256: await sha256Hex(input.md7),
      },
      tags,
      ...(input.role === undefined ? {} : { role: input.role }),
      ...copyMusic(input.music),
      addedAt: this.#now(),
      ...(input.derivedFrom && { derivedFrom: input.derivedFrom }),
      files: { original: originalFile, md7: MD7_FILE },
      tagKeys: tagKeysOf(tags),
    }

    // Files first, then the record: a failed write removes its files, and a failed record removes
    // the files it would have pointed at, so neither is ever left without the other.
    await this.#blobs.write(id, { [originalFile]: input.original, [MD7_FILE]: input.md7 })
    try {
      await db.add('samples', record)
    } catch (error) {
      // A concurrent import of the same file got there first: keep its record and files.
      const winner = await db.get('samples', id).catch(() => undefined)
      if (winner) return toSample(winner)
      await this.#blobs.remove(id).catch(() => undefined)
      throw toWorkspaceError(error)
    }
    return toSample(record)
  }

  async get(id: string): Promise<LibrarySample | undefined> {
    const record = await (await this.#open()).get('samples', id)
    return record && toSample(record)
  }

  /**
   * Looks up the first required tag, or else the role, through an index, then filters the rest in
   * memory.
   */
  async list(query: SampleQuery = {}): Promise<LibrarySample[]> {
    const db = await this.#open()
    const first = query.tags?.[0]
    const records =
      first !== undefined
        ? await db.getAllFromIndex('samples', 'tagKey', tagKey(first))
        : query.role !== undefined && query.role !== 'none'
          ? await db.getAllFromIndex('samples', 'role', query.role)
          : await db.getAll('samples')
    return records
      .map(toSample)
      .filter((sample) => matchesQuery(sample, query))
      .sort(compareSamples)
  }

  async readMd7(id: string): Promise<Uint8Array> {
    const record = await this.#record(id)
    return this.#blobs.read(id, record.files.md7)
  }

  async readOriginal(id: string): Promise<Uint8Array> {
    const record = await this.#record(id)
    return this.#blobs.read(id, record.files.original)
  }

  async update(id: string, changes: SampleChanges): Promise<LibrarySample> {
    const db = await this.#open()
    const tx = db.transaction('samples', 'readwrite')
    const record = await tx.store.get(id)
    if (!record) {
      tx.abort()
      await tx.done.catch(() => undefined)
      throw new WorkspaceError('not-found')
    }
    if (changes.name !== undefined) record.name = changes.name
    if (changes.tags !== undefined) {
      record.tags = normaliseTags(changes.tags)
      record.tagKeys = tagKeysOf(record.tags)
    }
    if (changes.role === null) delete record.role
    else if (changes.role !== undefined) record.role = changes.role
    if (changes.music !== undefined) {
      delete record.music
      Object.assign(record, copyMusic(changes.music))
    }
    await tx.store.put(record)
    await tx.done
    return toSample(record)
  }

  async fillMd7Hash(id: string, sha256: string): Promise<void> {
    const db = await this.#open()
    const tx = db.transaction('samples', 'readwrite')
    const record = await tx.store.get(id)
    if (record && record.md7.sha256 === undefined) {
      record.md7.sha256 = sha256
      await tx.store.put(record)
    }
    await tx.done
  }

  /**
   * Removes the record, then its files. The record goes first so there's never a record whose
   * files are gone. If removing the files fails, `sweepOrphans()` cleans them up later.
   */
  async remove(id: string): Promise<void> {
    await (await this.#open()).delete('samples', id)
    await this.#blobs.remove(id).catch(() => undefined)
  }

  /** Deletes OPFS folders that have no record (left by a crash mid-import). Returns their ids. */
  async sweepOrphans(): Promise<string[]> {
    const db = await this.#open()
    const known = new Set(await db.getAllKeys('samples'))
    const orphans = (await this.#blobs.list()).filter((hash) => !known.has(hash))
    for (const hash of orphans) await this.#blobs.remove(hash)
    return orphans
  }

  usage(): Promise<StorageUsage> {
    return storageUsage(this.#storage)
  }

  requestPersistence(): Promise<boolean> {
    return requestStoragePersistence(this.#storage)
  }
}
