/**
 * Tracks for the Turntable (ref 05 §7). It plays WAVs from the card's root folder, and the
 * device lists only the first 32 entries of a folder (ref 06 §3), so a track goes in the root,
 * under a name whose first 20 characters no other root entry shares, and only while the root has
 * room. No manifest names these files, so applying a Set leaves them alone.
 */
import { baseName, parentPath, type CardEntry, type CardStore } from '@/lib/card/card-store'
import { LIMITS } from '@/lib/card/types'
import { visibleEntries } from '@/lib/card/validate'
import { cardFileName } from './card-file-name'

export interface TrackSource {
  /** Library sample id. */
  id: string
  name: string
}

export interface TurntablePlan {
  /** The tracks that fit, with the root path each is written to. */
  tracks: { id: string; path: string }[]
  /** Ids of the tracks the root has no room for. */
  left: string[]
}

/**
 * Where each of `sources` goes in a root holding `entries`. Entries below the root are ignored, so
 * a whole card listing can be passed.
 */
export function planTurntableTracks(
  entries: readonly CardEntry[],
  sources: readonly TrackSource[],
): TurntablePlan {
  const root = entries.filter((entry) => parentPath(entry.path) === '')
  // Hidden names count against clashes too: FAT would refuse a second file of the same name.
  const taken = root.map((entry) => baseName(entry.path))
  let room = LIMITS.folderMaxEntries - visibleEntries(root).length
  const plan: TurntablePlan = { tracks: [], left: [] }
  for (const source of sources) {
    if (room <= 0) {
      plan.left.push(source.id)
      continue
    }
    const path = cardFileName(source.name, '', taken)
    taken.push(path)
    plan.tracks.push({ id: source.id, path })
    room--
  }
  return plan
}

/**
 * Copies `sources` into the card root as Turntable tracks, reading each one's MD-7 WAV with
 * `read`. Lists the root first, so the plan matches the card as it is now. Throws the first
 * failure; `onWritten` has by then been called for each track already on the card.
 */
export async function writeTurntableTracks(
  store: CardStore,
  sources: readonly TrackSource[],
  read: (id: string) => Promise<Uint8Array>,
  onWritten: (track: { id: string; path: string }) => void = () => {},
): Promise<TurntablePlan> {
  const plan = planTurntableTracks(await store.list(), sources)
  for (const track of plan.tracks) {
    await store.write(track.path, await read(track.id))
    onWritten(track)
  }
  return plan
}
