/** The user's own patches, in the workspace database's `myPatches` store. */
import { dx7FromHex } from '@/lib/patches/dx7'
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { toWorkspaceError } from './errors'
import { normaliseTags } from './samples-shared'
import type { MyPatch, MyPatchStore } from './types'

/** Whether a record read back from IndexedDB is a whole patch: it may be stale or hand-edited. */
function isMyPatch(record: Partial<MyPatch>): record is MyPatch {
  const { id, name, synth, original, edit, favourite, tags, addedAt } = record
  return (
    typeof id === 'string' &&
    typeof name === 'string' &&
    synth === 'dx7' &&
    typeof original === 'string' &&
    dx7FromHex(original) !== null &&
    (edit === undefined || (typeof edit === 'string' && dx7FromHex(edit) !== null)) &&
    typeof favourite === 'boolean' &&
    Array.isArray(tags) &&
    tags.every((tag) => typeof tag === 'string') &&
    typeof addedAt === 'number'
  )
}

export class IdbMyPatchStore implements MyPatchStore {
  readonly #db: () => Promise<WorkspaceDb>

  /** `db` defaults to `openWorkspaceDb()`. */
  constructor(db?: Promise<WorkspaceDb>) {
    let opened = db
    this.#db = () => (opened ??= openWorkspaceDb())
  }

  /** Every patch, oldest first, skipping stored records that aren't one. */
  async all(): Promise<MyPatch[]> {
    try {
      const records = await (await this.#db()).getAll('myPatches')
      return records.filter(isMyPatch).sort((a, b) => a.addedAt - b.addedAt)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  /** Stores `patch`, tidying its tags. */
  async put(patch: MyPatch): Promise<void> {
    try {
      await (await this.#db()).put('myPatches', { ...patch, tags: normaliseTags(patch.tags) })
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await (await this.#db()).delete('myPatches', id)
    } catch (error) {
      throw toWorkspaceError(error)
    }
  }
}
