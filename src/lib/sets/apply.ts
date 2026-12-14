/**
 * Carries out an `ApplyPlan` on a card folder (docs/plan/sets-build.md §4): the WAVs first, then
 * the set files in `SETS/`, then `load_info.json` and `SETS/active`, each through the firmware's
 * atomic save (ref 06 §6), then removals if the user asked. The first failure stops the run. No
 * WAV is ever written over, so until `load_info.json` is saved the card plays as before.
 */
import { CardStoreError, type CardStore } from '@/lib/card/card-store'
import { saveManifest } from '@/lib/card/adapters/save-manifest'
import { utf8Length } from '@/lib/card/parse'
import { MANIFEST_PATH } from '@/lib/card/types'

import { SetSyncError, type SetSyncStep } from './errors'
import { ACTIVE_PATH } from './card-sets'
import type { CardWrites } from './plan-apply'

export interface ApplyProgress {
  /** Bytes written so far, out of `total` (the plan's `totalBytes`). */
  done: number
  total: number
  /** The path just finished. */
  path: string
}

export interface ApplyOptions {
  /** Remove the plan's `removable` files after the manifest is saved. */
  removeUnused: boolean
}

function cardFailure(error: unknown, step: SetSyncStep, path: string): SetSyncError {
  const code = error instanceof CardStoreError ? error.code : 'unknown'
  return new SetSyncError(code, step, path, { cause: error })
}

export async function applyPlan(
  store: CardStore,
  plan: CardWrites,
  readSample: (sampleId: string) => Promise<Uint8Array>,
  options: ApplyOptions,
  onProgress: (progress: ApplyProgress) => void = () => undefined,
): Promise<void> {
  const total = plan.totalBytes
  let done = 0

  for (const write of plan.writes) {
    let bytes: Uint8Array
    try {
      bytes = await readSample(write.sampleId)
    } catch (error) {
      throw new SetSyncError('sample-missing', 'wav', write.path, { cause: error })
    }
    if (bytes.byteLength !== write.bytes) {
      throw new SetSyncError('sample-changed', 'wav', write.path)
    }
    try {
      await store.write(write.path, bytes)
    } catch (error) {
      throw cardFailure(error, 'wav', write.path)
    }
    done += write.bytes
    onProgress({ done, total, path: write.path })
  }

  const save = async (step: SetSyncStep, path: string, text: string) => {
    try {
      await saveManifest(store, text, path)
    } catch (error) {
      throw cardFailure(error, step, path)
    }
    done += utf8Length(text)
    onProgress({ done, total, path })
  }
  // The set the card plays now is copied first, before anything replaces it.
  for (const file of [plan.keep, plan.setFile]) {
    if (file) await save('manifest', file.path, file.text)
  }
  if (plan.manifest === 'changed') await save('manifest', MANIFEST_PATH, plan.manifestText)
  if (plan.pointer !== null) await save('pointer', ACTIVE_PATH, plan.pointer)

  if (!options.removeUnused) return
  for (const path of plan.removable) {
    try {
      await store.remove(path)
    } catch (error) {
      throw cardFailure(error, 'remove', path)
    }
    onProgress({ done, total, path })
  }
}
