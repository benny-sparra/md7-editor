/** Starred sound library voices, in the workspace database's `libraryFavourites` store. */
import { parseLibraryVoiceId, type LibraryVoiceId } from '@/lib/patches/library/types'
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import type { LibraryFavouriteStore } from './types'

/** Whether a key read back from IndexedDB is a voice id: it may be stale or hand-edited. */
const isVoiceId = (key: unknown): key is LibraryVoiceId =>
  typeof key === 'string' && parseLibraryVoiceId(key) !== undefined

export class IdbLibraryFavouriteStore implements LibraryFavouriteStore {
  readonly #db: () => Promise<WorkspaceDb>

  /** `db` defaults to `openWorkspaceDb()`. */
  constructor(db?: Promise<WorkspaceDb>) {
    let opened = db
    this.#db = () => (opened ??= openWorkspaceDb())
  }

  /** Every starred voice id, skipping stored keys that aren't one. */
  async all(): Promise<LibraryVoiceId[]> {
    try {
      const keys: unknown[] = await (await this.#db()).getAllKeys('libraryFavourites')
      return keys.filter(isVoiceId)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async set(id: LibraryVoiceId, favourite: boolean): Promise<void> {
    try {
      const db = await this.#db()
      if (favourite) await db.put('libraryFavourites', { id })
      else await db.delete('libraryFavourites', id)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
