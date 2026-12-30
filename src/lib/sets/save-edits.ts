/**
 * Saves edits to a Set over the one in the store, unless that has changed since they were begun.
 * Then the stored Set stays, and the edits are kept as a version of it.
 */
import { WorkspaceError } from '@/lib/workspace/errors'
import { contentKey, usedFiles, type SetContent } from './set-history'
import type { SetId, SetRecord, SetStore } from './types'

export interface SetEdits extends SetContent {
  id: SetId
  /** `contentKey()` of each stored Set the edits may replace: the ones they build on. */
  from: readonly string[]
}

type SaveOutcome =
  /** Saved, as this. */
  | { status: 'saved'; files: Record<string, string>; updatedAt: number }
  /** The stored Set was newer: it stays, and the edits are a version of it. */
  | { status: 'conflict' }
  /** The Set was deleted: its edits have nowhere to go. */
  | { status: 'gone' }

const isConflict = (failure: unknown) =>
  failure instanceof WorkspaceError && failure.code === 'conflict'

/** Puts `theirs` back on top of the just saved `mine`, which stays in the versions. */
async function keepNewer(store: SetStore, mine: SetRecord, theirs: SetRecord) {
  const written = await store.get(mine.id)
  // Written again since: that write stands, and both of these are in the versions.
  if (!written || contentKey(written) !== contentKey(mine)) return
  const updatedAt = written.updatedAt + 1
  try {
    await store.put({ ...written, info: theirs.info, files: theirs.files, updatedAt })
  } catch (failure) {
    if (!isConflict(failure)) throw failure
  }
}

export async function saveEdits(store: SetStore, edits: SetEdits): Promise<SaveOutcome> {
  const files = usedFiles(edits)
  const saved = contentKey({ info: edits.info, files })
  for (let attempt = 1; ; attempt++) {
    try {
      const stored = await store.get(edits.id)
      if (!stored) return { status: 'gone' }
      const theirs = contentKey(stored)
      const outdated = !edits.from.includes(theirs) && theirs !== saved
      const updatedAt = Math.max(Date.now(), stored.updatedAt + 1)
      // Built on the stored Set, so a rename or an apply recorded meanwhile is kept. The store
      // refuses it if the Set is written between the read above and this.
      const mine = { ...stored, info: edits.info, files, updatedAt }
      await store.put(mine)
      if (!outdated) return { status: 'saved', files, updatedAt }
      await keepNewer(store, mine, stored)
      return { status: 'conflict' }
    } catch (failure) {
      if (attempt < 3 && isConflict(failure)) continue
      throw failure
    }
  }
}
