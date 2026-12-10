/** Favourites, tags and the user's own versions of patches, in the workspace database's `patchMeta` store. */
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import { normaliseTags } from './samples-shared'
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

  /**
   * Stores `meta`, tidying its tags. A patch that's neither a favourite, tagged nor edited is
   * forgotten.
   */
  async set(meta: PatchMeta): Promise<void> {
    try {
      const db = await this.#db()
      const { index, favourite, juno, dx7 } = meta
      const tags = normaliseTags(meta.tags)
      if (!favourite && tags.length === 0 && !juno && !dx7) await db.delete('patchMeta', index)
      else {
        const edits = { ...(juno && { juno }), ...(dx7 && { dx7 }) }
        await db.put('patchMeta', { index, favourite, tags, ...edits })
      }
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
