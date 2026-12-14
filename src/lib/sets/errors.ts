import type { CardStoreErrorCode } from '@/lib/card/card-store'

/**
 * Why a sync step stopped. Card failures keep the store's code; the rest are about the Library
 * or the plan itself.
 */
export type SetSyncErrorCode =
  | CardStoreErrorCode
  /** The Set uses a Library sample the Library no longer has. */
  | 'sample-missing'
  /** The Library sample's bytes no longer match the size the plan was made with. */
  | 'sample-changed'

/** Which step of an apply failed, so the UI can say what the card still holds. */
export type SetSyncStep = 'wav' | 'manifest' | 'pointer' | 'remove' | 'export'

export class SetSyncError extends Error {
  readonly code: SetSyncErrorCode
  readonly step: SetSyncStep
  readonly path: string

  constructor(code: SetSyncErrorCode, step: SetSyncStep, path: string, options?: ErrorOptions) {
    super(`${step} ${code}: ${path}`, options)
    this.name = 'SetSyncError'
    this.code = code
    this.step = step
    this.path = path
  }
}
