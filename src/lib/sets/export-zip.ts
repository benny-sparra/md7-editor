/**
 * A Set as a zip laid out like a card (docs/plan/sets-build.md §2, "Exporting a Set"):
 * `load_info.json` at the root and each WAV the manifest uses at its card path, built from the
 * Library's MD-7 copies.
 */
import type { Zippable } from 'fflate'

import { ownValue } from '@/lib/own-value'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH } from '@/lib/card/types'
import type { SampleLibrary } from '@/lib/workspace/types'

import { SetSyncError } from './errors'
import { manifestPaths } from './plan-apply'
import type { SetRecord } from './types'

/** Throws `SetSyncError('sample-missing', 'export', path)` for a file the Library can't supply. */
export async function exportSetZip(set: SetRecord, library: SampleLibrary): Promise<Uint8Array> {
  const files: Zippable = {
    [MANIFEST_PATH]: [new TextEncoder().encode(serialiseLoadInfo(set.info)), { level: 6 }],
  }
  for (const path of manifestPaths(set.info)) {
    const sampleId = ownValue(set.files, path.toLowerCase())
    if (sampleId === undefined) throw new SetSyncError('sample-missing', 'export', path)
    try {
      // WAVs barely compress; storing them keeps the zip quick to build.
      files[path] = [await library.readMd7(sampleId), { level: 0 }]
    } catch (error) {
      throw new SetSyncError('sample-missing', 'export', path, { cause: error })
    }
  }
  // Loaded with the first zip, so the zip code stays out of the main chunk.
  const { zipSync } = await import('fflate')
  return zipSync(files)
}
