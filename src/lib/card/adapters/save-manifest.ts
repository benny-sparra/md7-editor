import type { CardStore } from '@/lib/card/card-store'
import { MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'

/**
 * Saves `load_info.json` the way the firmware does (ref 06 §6): write `load_info.json.tmp`, then
 * rename it over the manifest, so a failure never leaves a half-written manifest. On failure the
 * temp file is removed where possible and the original error is rethrown.
 */
export async function saveManifest(store: CardStore, text: string): Promise<void> {
  try {
    await store.write(MANIFEST_TMP_PATH, text)
    await store.rename(MANIFEST_TMP_PATH, MANIFEST_PATH)
  } catch (error) {
    await store.remove(MANIFEST_TMP_PATH).catch(() => undefined)
    throw error
  }
}
