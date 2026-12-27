/** Why a workspace backup couldn't be made or restored. Components turn these codes into text. */
export type BackupErrorCode =
  /** Not a zip, or one the editor didn't make. */
  | 'not-a-backup'
  /** Made by a newer version of the editor than this one. */
  | 'too-new'
  /** Zipped again by something else, which compresses or encrypts what's inside. */
  | 'repacked'
  /** Cut short, changed or malformed: something in it doesn't hold together. */
  | 'damaged'
  /** Over `BACKUP_LIMITS`. */
  | 'too-large'
  /** The browser won't store the samples it would add. */
  | 'no-space'
  /** Another tab is restoring. */
  | 'busy'

export class BackupError extends Error {
  readonly code: BackupErrorCode

  /** `detail` says what was wrong, for a developer reading the error. */
  constructor(code: BackupErrorCode, detail?: string, options?: ErrorOptions) {
    super(detail ? `${code}: ${detail}` : code, options)
    this.name = 'BackupError'
    this.code = code
  }
}

const MiB = 1024 ** 2

/** What a backup may hold. Its total size is bounded only by what the browser lets a site store. */
export const BACKUP_LIMITS = {
  /** Entries in the zip's directory. */
  entries: 100_000,
  /** The zip's directory, which is read whole. */
  directoryBytes: 32 * MiB,
  /** `workspace.json`, which is read whole. */
  workspaceBytes: 128 * MiB,
  /** One audio file, which is read whole. */
  audioBytes: 512 * MiB,
}

export type BackupLimits = typeof BACKUP_LIMITS
