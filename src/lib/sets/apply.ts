/**
 * Carries out an `ApplyPlan` on a card folder (docs/plan/sets-build.md §4): the WAVs first, then
 * the manifest through the firmware's atomic save (ref 06 §6), then removals if the user asked.
 * The first failure stops the run. Until the manifest is saved the card's old manifest stays in
 * place, and it only names files that were already there, so the card still plays as before.
 */
import { CardStoreError, type CardStore } from '@/lib/card/card-store'
import { saveManifest } from '@/lib/card/adapters/save-manifest'
import { utf8Length } from '@/lib/card/parse'
import { MANIFEST_PATH } from '@/lib/card/types'

import { SetSyncError, type SetSyncStep } from './errors'
import type { ApplyPlan } from './plan-apply'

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
  plan: ApplyPlan,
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

  if (plan.manifest === 'changed') {
    try {
      await saveManifest(store, plan.manifestText)
    } catch (error) {
      throw cardFailure(error, 'manifest', MANIFEST_PATH)
    }
    done += utf8Length(plan.manifestText)
    onProgress({ done, total, path: MANIFEST_PATH })
  }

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
