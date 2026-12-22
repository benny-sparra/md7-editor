/** Why a workspace operation failed. Components turn these codes into text. */
export type WorkspaceErrorCode =
  | 'not-found'
  | 'quota'
  | 'unavailable'
  /** The record changed since the copy being saved was read. */
  | 'conflict'
  /** A newer version of the app has upgraded the database; only a reload helps. */
  | 'outdated'
  | 'unknown'

export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode

  constructor(code: WorkspaceErrorCode, options?: { cause?: unknown }) {
    super(code, options)
    this.name = 'WorkspaceError'
    this.code = code
  }
}

const errorName = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error ? error.name : undefined

/** True when `error` is a `DOMException` (or look-alike) called `name`. */
export const isNamed = (error: unknown, name: string) => errorName(error) === name

/** Turns an OPFS or IndexedDB error into a `WorkspaceError`, keeping the original as `cause`. */
export function toWorkspaceError(error: unknown): WorkspaceError {
  if (error instanceof WorkspaceError) return error
  const codes: Record<string, WorkspaceErrorCode> = {
    NotFoundError: 'not-found',
    QuotaExceededError: 'quota',
    NotAllowedError: 'unavailable',
    SecurityError: 'unavailable',
    InvalidStateError: 'unavailable',
    VersionError: 'outdated',
  }
  const name = errorName(error)
  const code = (typeof name === 'string' && Object.hasOwn(codes, name) && codes[name]) || 'unknown'
  return new WorkspaceError(code, { cause: error })
}
