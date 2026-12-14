import type { CardStore } from '@/lib/card/card-store'
import { MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'

/**
 * Saves `load_info.json` the way the firmware does (ref 06 §6): write `load_info.json.tmp`, then
 * rename it over the manifest, so a failure never leaves a half-written manifest. On failure the
 * temp file is removed where possible and the original error is rethrown. `path` saves another
 * small file the same way, such as a set's copy of its manifest.
 */
export async function saveManifest(
  store: CardStore,
  text: string,
  path: string = MANIFEST_PATH,
): Promise<void> {
  const temp = path === MANIFEST_PATH ? MANIFEST_TMP_PATH : `${path}.tmp`
  try {
    await store.write(temp, text)
    await store.rename(temp, path)
  } catch (error) {
    await store.remove(temp).catch(() => undefined)
    throw error
  }
}
