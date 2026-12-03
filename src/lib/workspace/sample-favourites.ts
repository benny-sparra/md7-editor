/** Starred card files, in the workspace database's `sampleFavourites` store. */
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import type { SampleFavouriteStore } from './types'

export class IdbSampleFavouriteStore implements SampleFavouriteStore {
  readonly #db: () => Promise<WorkspaceDb>

  /** `db` defaults to `openWorkspaceDb()`. */
  constructor(db?: Promise<WorkspaceDb>) {
    let opened = db
    this.#db = () => (opened ??= openWorkspaceDb())
  }

  async all(): Promise<string[]> {
    try {
      return await (await this.#db()).getAllKeys('sampleFavourites')
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async set(file: string, favourite: boolean): Promise<void> {
    try {
      const db = await this.#db()
      const key = file.toLowerCase()
      if (favourite) await db.put('sampleFavourites', { file: key })
      else await db.delete('sampleFavourites', key)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
