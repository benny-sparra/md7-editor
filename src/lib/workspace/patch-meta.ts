/** Favourites, tags and the user's own names and versions of patches, in the workspace database's `patchMeta` store. */
import { workspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import { normaliseTags } from './samples-shared'
import type { PatchMeta, PatchMetaStore } from './types'

export class IdbPatchMetaStore implements PatchMetaStore {
  readonly #db: () => Promise<WorkspaceDb>

  /** `db` is for tests; see `workspaceDb`. */
  constructor(db?: Promise<WorkspaceDb>) {
    this.#db = workspaceDb(db)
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
   * Stores `meta`, tidying its tags. A patch that's neither a favourite, tagged, renamed, edited
   * nor on a card is forgotten.
   */
  async set(meta: PatchMeta): Promise<void> {
    try {
      const db = await this.#db()
      const { index, favourite, name, juno, dx7, saved } = meta
      const tags = normaliseTags(meta.tags)
      if (!favourite && tags.length === 0 && !name && !juno && !dx7 && !saved) {
        await db.delete('patchMeta', index)
      } else {
        const own = {
          ...(name && { name }),
          ...(juno && { juno }),
          ...(dx7 && { dx7 }),
          ...(saved && { saved }),
        }
        await db.put('patchMeta', { index, favourite, tags, ...own })
      }
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
