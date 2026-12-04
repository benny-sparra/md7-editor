/**
 * One code per failure the hooks report, prefixed by where it came from, so the UI can map each
 * to a message key (`errors.card.not-allowed` and so on) without knowing the error classes.
 */
import { CardStoreError, type CardStoreErrorCode } from '@/lib/card/card-store'
import { MidiAccessError, type MidiAccessErrorCode } from '@/lib/midi/midi-access'
import { SetSyncError } from '@/lib/sets/errors'
import { SetZipError, type SetZipErrorCode } from '@/lib/sets/read-set-zip'
import type { ConvertResult } from '@/lib/wav/convert'
import { WorkspaceError, type WorkspaceErrorCode } from '@/lib/workspace/errors'

type ConvertErrorCode = Extract<ConvertResult, { status: 'error' }>['code']

export type DeviceErrorCode =
  | `card.${CardStoreErrorCode}`
  | `workspace.${WorkspaceErrorCode}`
  | `midi.${MidiAccessErrorCode}`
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

/** Maps a thrown error to its code. */
export function toDeviceErrorCode(error: unknown): DeviceErrorCode {
  if (error instanceof SetSyncError) {
    if (error.code === 'sample-missing' || error.code === 'sample-changed') {
      return `sets.${error.code}`
    }
    return `card.${error.code}`
  }
  if (error instanceof SetZipError) return `sets.zip-${error.code}`
  if (error instanceof CardStoreError) return `card.${error.code}`
  if (error instanceof WorkspaceError) return `workspace.${error.code}`
  if (error instanceof MidiAccessError) return `midi.${error.code}`
  return 'unknown'
}
