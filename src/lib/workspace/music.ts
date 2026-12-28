/** Rules for a sample's tempo and key (docs/plan/import-metadata.md §4), shared by its stores. */
import { readLoopInfo } from '@/lib/wav/loop-info'
import type { MusicalKey, SampleMusic, WavInfo } from '@/lib/wav/types'
import { isOneShot } from './facets'
import { musicFromName } from './name-music'
import type { SampleQuery } from './types'

/** A copy of `music` to spread into a sample: `{}` when there's nothing in it, so none is stored. */
export function copyMusic(music: SampleMusic | undefined): { music?: SampleMusic } {
  if (!music) return {}
  const { bpm, key, oneShot } = music
  if (bpm === undefined && key === undefined && oneShot === undefined) return {}
  return {
    music: {
      ...(bpm === undefined ? {} : { bpm }),
      ...(key === undefined ? {} : { key: { ...key } }),
      ...(oneShot === undefined ? {} : { oneShot }),
    },
  }
}

/**
 * What an imported file says of its tempo and key, and what its name says where it doesn't.
 * `original` is the file's bytes, `name` its name without the extension, and `info` its MD-7 copy.
 */
export function importedMusic(original: Uint8Array, name: string, info: WavInfo): SampleMusic {
  const stated = readLoopInfo(original)
  const loop = !isOneShot({ md7: { info, bytes: 0 }, music: stated })
  const seconds = info.sampleRate > 0 ? info.frames / info.sampleRate : 0
  return { ...musicFromName(name, loop ? seconds : null), ...stated }
}

/** Whether `key` is what `wanted` asks for: the same note, and the same scale if it names one. */
export const matchesKey = (key: MusicalKey | undefined, wanted: MusicalKey) =>
  key?.tonic === wanted.tonic && (wanted.minor === undefined || key.minor === wanted.minor)

/** Whether a sample passes the tempo and key parts of `query`. */
export function matchesMusic(
  music: SampleMusic | undefined,
  { bpm, key }: Pick<SampleQuery, 'bpm' | 'key'>,
): boolean {
  if (key && !matchesKey(music?.key, key)) return false
  if (bpm?.min === undefined && bpm?.max === undefined) return true
  const tempo = music?.bpm
  return tempo !== undefined && tempo >= (bpm.min ?? 0) && tempo <= (bpm.max ?? Infinity)
}

/**
 * What a copy made by editing a sample keeps of its `music`: no edit changes the tempo or key, but
 * one can cut a loop down to a one-shot, so a loop's flag goes and its length decides.
 */
export const editedMusic = (music: SampleMusic | undefined): SampleMusic => {
  const { oneShot, ...rest } = music ?? {}
  return oneShot ? { ...rest, oneShot } : rest
}
