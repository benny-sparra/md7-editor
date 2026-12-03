/**
 * An in-memory `SetStore`, for hook and component tests and for the app until the IndexedDB store
 * (SET1) lands. It copies what it is given and what it returns, as the IndexedDB store will.
 */
import {
  SET_VERSION_LIMIT,
  type SetId,
  type SetRecord,
  type SetStore,
  type SetVersion,
} from './types'

export class MemorySetStore implements SetStore {
  readonly #sets = new Map<SetId, SetRecord>()
  /** Oldest first, as they were saved. */
  readonly #versions = new Map<SetId, SetVersion[]>()
  readonly #listeners = new Set<() => void>()
  readonly #now: () => number

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? Date.now
  }

  #notify() {
    for (const listener of this.#listeners) listener()
  }

  async list(): Promise<SetRecord[]> {
    return [...this.#sets.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((set) => structuredClone(set))
  }

  async get(id: SetId): Promise<SetRecord | undefined> {
    const set = this.#sets.get(id)
    return set && structuredClone(set)
  }

  async put(set: SetRecord): Promise<void> {
    const copy = structuredClone(set)
    this.#sets.set(copy.id, copy)
    const versions = this.#versions.get(copy.id) ?? []
    versions.push({
      setId: copy.id,
      savedAt: this.#now(),
      info: structuredClone(copy.info),
      files: { ...copy.files },
    })
    if (versions.length > SET_VERSION_LIMIT) versions.splice(0, versions.length - SET_VERSION_LIMIT)
    this.#versions.set(copy.id, versions)
    this.#notify()
  }

  async remove(id: SetId): Promise<void> {
    const existed = this.#sets.delete(id)
    this.#versions.delete(id)
    if (existed) this.#notify()
  }

  async versions(id: SetId): Promise<SetVersion[]> {
    return (this.#versions.get(id) ?? []).map((version) => structuredClone(version)).toReversed()
  }

  async usedBy(sampleId: string): Promise<SetId[]> {
    return (await this.list())
      .filter((set) => Object.values(set.files).includes(sampleId))
      .map((set) => set.id)
  }

  subscribe(listener: () => void): () => void {
    // A wrapper, so subscribing the same function twice gives two independent subscriptions.
    const call = () => listener()
    this.#listeners.add(call)
    return () => {
      this.#listeners.delete(call)
    }
  }
}
