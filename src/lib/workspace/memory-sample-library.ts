/**
 * An in-memory `SampleLibrary` with the same behaviour as `OpfsIdbSampleLibrary`, for hook and
 * component tests. Usage counts the bytes it holds against a fixed quota.
 */
import { WorkspaceError } from './errors'
import { copyMusic } from './music'
import {
  cloneSample,
  compareSamples,
  matchesQuery,
  normaliseTags,
  sampleId,
  sha256Hex,
} from './samples-shared'
import type {
  LibrarySample,
  SampleChanges,
  SampleLibrary,
  SampleQuery,
  StorageUsage,
} from './types'

interface Entry {
  sample: LibrarySample
  original: Uint8Array
  md7: Uint8Array
}

export class MemorySampleLibrary implements SampleLibrary {
  readonly #entries = new Map<string, Entry>()
  readonly #quota: number
  readonly #now: () => number
  #persisted = false

  constructor(options: { quota?: number; now?: () => number } = {}) {
    this.#quota = options.quota ?? 1024 ** 3
    this.#now = options.now ?? Date.now
  }

  #entry(id: string): Entry {
    const entry = this.#entries.get(id)
    if (!entry) throw new WorkspaceError('not-found')
    return entry
  }

  async add(input: Parameters<SampleLibrary['add']>[0]): Promise<LibrarySample> {
    const id = await sampleId(input)
    const existing = this.#entries.get(id)
    if (existing) return cloneSample(existing.sample)
    const sample: LibrarySample = {
      id,
      name: input.name,
      source: {
        fileName: input.fileName,
        info: input.originalInfo,
        ...(input.mimeType === undefined ? {} : { mimeType: input.mimeType }),
      },
      md7: { info: input.md7Info, bytes: input.md7.byteLength, sha256: await sha256Hex(input.md7) },
      tags: normaliseTags(input.tags),
      ...(input.role === undefined ? {} : { role: input.role }),
      ...copyMusic(input.music),
      addedAt: this.#now(),
      ...(input.derivedFrom && { derivedFrom: input.derivedFrom }),
    }
    const used = (await this.usage()).used
    if (used + input.original.byteLength + input.md7.byteLength > this.#quota) {
      throw new WorkspaceError('quota')
    }
    this.#entries.set(id, {
      sample: cloneSample(sample),
      original: input.original.slice(),
      md7: input.md7.slice(),
    })
    return cloneSample(sample)
  }

  async get(id: string): Promise<LibrarySample | undefined> {
    const entry = this.#entries.get(id)
    return entry && cloneSample(entry.sample)
  }

  async list(query: SampleQuery = {}): Promise<LibrarySample[]> {
    return [...this.#entries.values()]
      .map((entry) => cloneSample(entry.sample))
      .filter((sample) => matchesQuery(sample, query))
      .sort(compareSamples)
  }

  async readMd7(id: string): Promise<Uint8Array> {
    return this.#entry(id).md7.slice()
  }

  async readOriginal(id: string): Promise<Uint8Array> {
    return this.#entry(id).original.slice()
  }

  async update(id: string, changes: SampleChanges): Promise<LibrarySample> {
    const { sample } = this.#entry(id)
    if (changes.name !== undefined) sample.name = changes.name
    if (changes.tags !== undefined) sample.tags = normaliseTags(changes.tags)
    if (changes.role === null) delete sample.role
    else if (changes.role !== undefined) sample.role = changes.role
    if (changes.music !== undefined) {
      delete sample.music
      Object.assign(sample, copyMusic(changes.music))
    }
    return cloneSample(sample)
  }

  async fillMd7Hash(id: string, sha256: string): Promise<void> {
    const sample = this.#entries.get(id)?.sample
    if (sample) sample.md7.sha256 ??= sha256
  }

  async remove(id: string): Promise<void> {
    this.#entries.delete(id)
  }

  async usage(): Promise<StorageUsage> {
    let used = 0
    for (const entry of this.#entries.values()) {
      used += entry.original.byteLength + entry.md7.byteLength
    }
    return { used, quota: this.#quota, persisted: this.#persisted }
  }

  async requestPersistence(): Promise<boolean> {
    this.#persisted = true
    return true
  }
}
