/**
 * Sets in the workspace's IndexedDB (docs/plan/sets-build.md §2–3). Each `put` saves the Set and a
 * version of it in one transaction, keeping the newest `SET_VERSION_LIMIT` versions for undo.
 *
 * Other tabs share the database. Each row counts its writes, and the store remembers the count
 * each record it hands out was read at, so `put` refuses with `conflict` a copy the stored Set has
 * moved on from. It remembers them by the record's `origin` object, which a copy made by spreading
 * the record keeps. A `BroadcastChannel` tells the other tabs to read again.
 */
import {
  SET_VERSION_LIMIT,
  type SetId,
  type SetRecord,
  type SetStore,
  type SetVersion,
} from '@/lib/sets/types'
import { openWorkspaceDb, type SetRow, type WorkspaceDb } from './db'
import { toWorkspaceError, WorkspaceError } from './errors'

const CHANNEL = 'md7-editor.sets'

const versionRange = (setId: SetId) => IDBKeyRange.bound([setId, -Infinity], [setId, Infinity])

/** Most recently updated first; ties by id, so the order is stable. */
const byUpdated = (a: SetRecord, b: SetRecord) =>
  b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A row also counts its writes; rows from before the count have none. */
type Row = SetRow & { revision?: number }

const toRow = (set: SetRecord, revision: number): Row => ({
  ...set,
  sampleIds: [...new Set(Object.values(set.files))],
  revision,
})

export class IdbSetStore implements SetStore {
  readonly #db: () => Promise<WorkspaceDb>
  readonly #now: () => number
  readonly #listeners = new Set<() => void>()
  /** Open while anything is subscribed. */
  #channel: BroadcastChannel | null = null
  /** The revision each record handed out was read at, by its `origin`. */
  readonly #read = new WeakMap<SetRecord['origin'], number>()

  /** `db` defaults to `openWorkspaceDb()`. */
  constructor(options: { db?: Promise<WorkspaceDb>; now?: () => number } = {}) {
    let opened = options.db
    this.#db = () => (opened ??= openWorkspaceDb())
    this.#now = options.now ?? Date.now
  }

  #toSet({ sampleIds: _sampleIds, revision = 0, ...set }: Row): SetRecord {
    this.#read.set(set.origin, revision)
    return set
  }

  #emit() {
    for (const listener of this.#listeners) listener()
  }

  /** Tells this tab's listeners, then the other tabs'. A channel doesn't hear its own posts. */
  #notify() {
    this.#emit()
    const channel = this.#channel ?? new BroadcastChannel(CHANNEL)
    // A BroadcastChannel is same-origin only and takes no target origin.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    channel.postMessage(null)
    if (channel !== this.#channel) channel.close()
  }

  async list(): Promise<SetRecord[]> {
    try {
      const rows = await (await this.#db()).getAll('sets')
      return rows.map((row) => this.#toSet(row)).sort(byUpdated)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async get(id: SetId): Promise<SetRecord | undefined> {
    try {
      const row = await (await this.#db()).get('sets', id)
      return row && this.#toSet(row)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async put(set: SetRecord): Promise<void> {
    try {
      const db = await this.#db()
      const tx = db.transaction(['sets', 'setVersions'], 'readwrite')
      const sets = tx.objectStore('sets')
      const versions = tx.objectStore('setVersions')
      const range = versionRange(set.id)
      const row: Row | undefined = await sets.get(set.id)
      const stored = row?.revision ?? 0
      const base = this.#read.get(set.origin)
      if (row && base !== undefined && base !== stored) throw new WorkspaceError('conflict')
      void sets.put(toRow(set, stored + 1))
      // Two saves in the same millisecond would share a key; keep each version by moving the
      // later one on a millisecond.
      const keys = await versions.getAllKeys(range)
      const last = keys.at(-1)?.[1]
      const savedAt = last === undefined ? this.#now() : Math.max(this.#now(), last + 1)
      void versions.put({
        setId: set.id,
        savedAt,
        info: structuredClone(set.info),
        files: { ...set.files },
      })
      const excess = keys.length + 1 - SET_VERSION_LIMIT
      for (const key of keys.slice(0, Math.max(0, excess))) void versions.delete(key)
      await tx.done
    } catch (error) {
      throw toWorkspaceError(error)
    }
    this.#notify()
  }

  async remove(id: SetId): Promise<void> {
    let existed: boolean
    try {
      const db = await this.#db()
      const tx = db.transaction(['sets', 'setVersions'], 'readwrite')
      const sets = tx.objectStore('sets')
      existed = (await sets.getKey(id)) !== undefined
      void sets.delete(id)
      void tx.objectStore('setVersions').delete(versionRange(id))
      await tx.done
    } catch (error) {
      throw toWorkspaceError(error)
    }
    if (existed) this.#notify()
  }

  async versions(id: SetId): Promise<SetVersion[]> {
    try {
      const versions = await (await this.#db()).getAll('setVersions', versionRange(id))
      return versions.toReversed()
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async usedBy(sampleId: string): Promise<SetId[]> {
    try {
      const rows = await (await this.#db()).getAllFromIndex('sets', 'bySample', sampleId)
      return rows
        .map((row) => this.#toSet(row))
        .sort(byUpdated)
        .map((set) => set.id)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  subscribe(listener: () => void): () => void {
    // Wrapped, so the same function subscribed twice is called twice and unsubscribes once.
    const call = () => listener()
    this.#listeners.add(call)
    if (!this.#channel) {
      this.#channel = new BroadcastChannel(CHANNEL)
      this.#channel.addEventListener('message', () => this.#emit())
    }
    return () => {
      this.#listeners.delete(call)
      if (this.#listeners.size > 0) return
      this.#channel?.close()
      this.#channel = null
    }
  }
}
