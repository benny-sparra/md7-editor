/**
 * Edits the page went away with before they were saved. A page being closed or reloaded can't wait
 * for IndexedDB, but `localStorage` is written before the call returns: the edits are kept there,
 * and the next load saves them before it reads the Sets.
 *
 * Each open page keeps its own under its own key, so two pages never replace each other's. Several
 * loads may save the same edits at once, such as when the browser restores its tabs: whichever
 * comes second finds them stored, or in the versions, and leaves the Set alone.
 */
import { parseLoadInfo } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { saveEdits, type SetEdits } from './save-edits'
import { contentKey, usedFiles } from './set-history'
import type { SetStore } from './types'

const KEY_PREFIX = 'md7-editor.unsaved-edits.'

export interface UnsavedEdits extends SetEdits {
  /** When the last of them was made. */
  at: number
}

/** Keeps `edits` for the next load, in place of any `page` kept before. False if it can't. */
export function keepUnsavedEdits(page: string, edits: UnsavedEdits): boolean {
  const { id, info, files, from, at } = edits
  try {
    const kept = JSON.stringify({ id, manifest: serialiseLoadInfo(info), files, from, at })
    globalThis.localStorage.setItem(KEY_PREFIX + page, kept)
    return true
  } catch {
    return false
  }
}

/** Forgets what `page` kept, once it is saved. */
export function forgetUnsavedEdits(page: string) {
  try {
    globalThis.localStorage.removeItem(KEY_PREFIX + page)
  } catch {
    // Without storage nothing was kept.
  }
}

const isString = (value: unknown) => typeof value === 'string'

/** Null for anything `keepUnsavedEdits` wouldn't have written. */
function parseKept(text: string): UnsavedEdits | null {
  let kept: unknown
  try {
    kept = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof kept !== 'object' || kept === null) return null
  const { id, manifest, files, from, at } = kept as Record<string, unknown>
  if (typeof id !== 'string' || typeof manifest !== 'string' || typeof at !== 'number') return null
  if (!Array.isArray(from) || !from.every(isString)) return null
  if (typeof files !== 'object' || files === null || !Object.values(files).every(isString)) {
    return null
  }
  const { info, issues } = parseLoadInfo(manifest)
  // Read as an empty manifest, which would empty the Set.
  if (
    issues.some(({ code }) => code === 'manifest.invalid-json' || code === 'manifest.too-large')
  ) {
    return null
  }
  return { id, info, files: files as Record<string, string>, from, at }
}

/** What every page kept, by page, oldest first. */
function readKept() {
  const found: { page: string; edits: UnsavedEdits }[] = []
  try {
    const storage = globalThis.localStorage
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
    for (const key of keys) {
      if (!key?.startsWith(KEY_PREFIX)) continue
      const page = key.slice(KEY_PREFIX.length)
      const edits = parseKept(storage.getItem(key) ?? '')
      if (edits) found.push({ page, edits })
      else forgetUnsavedEdits(page)
    }
  } catch {
    // Without storage nothing was kept.
  }
  return found.sort((a, b) => a.edits.at - b.edits.at)
}

/** They were saved after all, just as the page went away or by another load. */
async function alreadySaved(store: SetStore, edits: UnsavedEdits): Promise<boolean> {
  const key = contentKey({ info: edits.info, files: usedFiles(edits) })
  const stored = await store.get(edits.id)
  if (stored && contentKey(stored) === key) return true
  // Saved, and the Set edited again since.
  const versions = await store.versions(edits.id)
  return versions.some((version) => version.savedAt >= edits.at && contentKey(version) === key)
}

/**
 * Saves the edits earlier pages kept. `conflict` when a Set had changed since, so its edits became
 * a version; `failure` is why any couldn't be saved, which are kept for the load after.
 */
export async function saveKeptEdits(
  store: SetStore,
): Promise<{ conflict: boolean; failure?: unknown }> {
  const result: { conflict: boolean; failure?: unknown } = { conflict: false }
  for (const { page, edits } of readKept()) {
    try {
      if (!(await alreadySaved(store, edits))) {
        const { status } = await saveEdits(store, edits)
        if (status === 'conflict') result.conflict = true
      }
      forgetUnsavedEdits(page)
    } catch (failure) {
      result.failure = failure
    }
  }
  return result
}
