/** Favourites and notes per patch, in the workspace database's `patchMeta` store. */
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import type { PatchMeta, PatchMetaStore } from './types'

export class IdbPatchMetaStore implements PatchMetaStore {
  readonly #db: () => Promise<WorkspaceDb>

  /** `db` defaults to `openWorkspaceDb()`. */
  constructor(db?: Promise<WorkspaceDb>) {
    let opened = db
    this.#db = () => (opened ??= openWorkspaceDb())
  }

  /** Every patch with metadata, by index. */
  async all(): Promise<PatchMeta[]> {
    try {
      return await (await this.#db()).getAll('patchMeta')
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  /** Stores `meta`. A patch that's neither a favourite nor has a note is forgotten. */
  async set(meta: PatchMeta): Promise<void> {
    try {
      const db = await this.#db()
      const { index, favourite, note } = meta
      if (!favourite && note === '') await db.delete('patchMeta', index)
      else await db.put('patchMeta', { index, favourite, note })
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
