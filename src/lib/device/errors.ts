/**
 * One code per failure the hooks report, prefixed by where it came from, so the UI can map each
 * to a message key (`errors.card.not-allowed` and so on) without knowing the error classes.
 */
import { CardStoreError, type CardStoreErrorCode } from '@/lib/card/card-store'
import { MidiAccessError, type MidiAccessErrorCode } from '@/lib/midi/midi-access'
import { SetSyncError } from '@/lib/sets/errors'
import { SessionError, type SessionErrorCode } from '@/lib/sysex/session'
import { SetZipError, type SetZipErrorCode } from '@/lib/sets/read-set-zip'
import type { ConvertResult } from '@/lib/wav/convert'
import { BackupError, type BackupErrorCode } from '@/lib/workspace/backup-errors'
import { WorkspaceError, type WorkspaceErrorCode } from '@/lib/workspace/errors'

type ConvertErrorCode = Extract<ConvertResult, { status: 'error' }>['code']

export type DeviceErrorCode =
  | `card.${CardStoreErrorCode}`
  | `workspace.${WorkspaceErrorCode}`
  /** A backup of the workspace that couldn't be made or restored. */
  | `backup.${BackupErrorCode}`
  | `midi.${MidiAccessErrorCode}`
  /** The MD-7 over USB: what its SysEx session reported (`SessionError`). */
  | `device.${SessionErrorCode}`
  /** No MD-7 USB MIDI port was found. */
  | 'device.not-connected'
  | `convert.${ConvertErrorCode}`
  /** The card is already planning, applying or importing. */
  | 'card.busy'
  /** The plan was made for a different card than the one open now. */
  | 'card.changed'
  /** A Set uses a Library sample that is gone, or whose bytes changed since the plan was made. */
  | 'sets.sample-missing'
  | 'sets.sample-changed'
  /** A zip refused as a Set (`readSetZip`). */
  | `sets.zip-${SetZipErrorCode}`
  /** A file isn't a WAV the app can read. */
  | 'wav.unreadable'
  /** The browser has no Web Audio. */
  | 'audio.unavailable'
  /** The browser couldn't decode a file for playback. */
  | 'audio.decode-failed'
  | 'unknown'

/** The MD-7's own reason, when a store error carries one as its cause. */
function sessionCause(error: unknown): SessionError | null {
  // The chain is short; the bound only guards against a cycle.
  for (let depth = 0; depth < 5 && error instanceof Error; depth++) {
    if (error instanceof SessionError) return error
    error = error.cause
  }
  return null
}

/** Maps a thrown error to its code. */
export function toDeviceErrorCode(error: unknown): DeviceErrorCode {
  const named = error instanceof CardStoreError || error instanceof SetSyncError
  if (named && error.code === 'unknown') {
    const reason = sessionCause(error)
    if (reason) return `device.${reason.code}`
  }
  if (error instanceof SessionError) return `device.${error.code}`
  if (error instanceof SetSyncError) {
    if (error.code === 'sample-missing' || error.code === 'sample-changed') {
      return `sets.${error.code}`
    }
    return `card.${error.code}`
  }
  if (error instanceof SetZipError) return `sets.zip-${error.code}`
  if (error instanceof CardStoreError) return `card.${error.code}`
  if (error instanceof BackupError) return `backup.${error.code}`
  if (error instanceof WorkspaceError) return `workspace.${error.code}`
  if (error instanceof MidiAccessError) return `midi.${error.code}`
  return 'unknown'
}
