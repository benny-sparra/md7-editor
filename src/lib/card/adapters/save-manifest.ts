import type { CardEntry, CardStore } from '@/lib/card/card-store'
import { MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'

/** The entry for the file at `path` as the card spells it: FAT names ignore case. */
export function findFile(entries: readonly CardEntry[], path: string): CardEntry | undefined {
  const key = path.toLowerCase()
  return entries.find((entry) => entry.kind === 'file' && entry.path.toLowerCase() === key)
}

/**
 * Saves `load_info.json` the way the firmware does (ref 06 §6): write `load_info.json.tmp`, then
 * rename it over the manifest, so a failure never leaves a half-written manifest. On failure the
 * temp file is removed where possible and the original error is rethrown. `path` saves another
 * small file the same way, such as a set's copy of its manifest. A manifest the card spells with
 * other capitals keeps that name, so there is never a second one.
 */
export async function saveManifest(
  store: CardStore,
  text: string,
  path: string = MANIFEST_PATH,
): Promise<void> {
  const temp = path === MANIFEST_PATH ? MANIFEST_TMP_PATH : `${path}.tmp`
  const target = path === MANIFEST_PATH ? (findFile(await store.list(), path)?.path ?? path) : path
  try {
    await store.write(temp, text)
    await store.rename(temp, target)
  } catch (error) {
    await store.remove(temp).catch(() => undefined)
    throw error
  }
}
