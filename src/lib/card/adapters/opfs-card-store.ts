import { normaliseCardPath } from '@/lib/card/card-store'
import { FsaCardStore, canWrite, toCardStoreError, type FsaDirectoryHandle } from './fsa-card-store'

/**
 * A card kept in the origin private file system, such as the app's demo card. It is an
 * `FsaCardStore` over a sub-folder of `navigator.storage.getDirectory()`, created if missing.
 */
export class OpfsCardStore extends FsaCardStore {
  /** Opens `folder` (for example `demo-card` or `fixture-cards/typical`) below the OPFS root. */
  static async openFolder(folder: string, root?: FsaDirectoryHandle): Promise<OpfsCardStore> {
    const path = normaliseCardPath(folder)
    try {
      let handle: FsaDirectoryHandle = root ?? (await navigator.storage.getDirectory())
      for (const segment of path === '' ? [] : path.split('/')) {
        handle = await handle.getDirectoryHandle(segment, { create: true })
      }
      return new OpfsCardStore(handle, await canWrite(handle))
    } catch (error) {
      throw toCardStoreError(error, folder, 'not-a-folder')
    }
  }
}
