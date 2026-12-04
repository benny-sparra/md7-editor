/**
 * Names for samples copied onto the card (docs/v1-spec.md §5.2): ASCII `[A-Za-z0-9 _-]`, short
 * enough that the device's 20-character display tells them apart (ref 06 §3), and unique in their
 * folder.
 */
import { LIMITS } from '@/lib/card/types'

const EXTENSION = '.wav'
/** Room for the extension inside the characters the device shows. */
const STEM_MAX = LIMITS.nameDisplayChars - EXTENSION.length

/** `name` without its extension, cut down to the characters the spec allows. */
export function sanitiseStem(name: string): string {
  const stem = name
    .replace(/\.[^./]*$/, '')
    .normalize('NFKD')
    // Accents split off by NFKD go, so `é` becomes `e`.
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 _-]+/g, '_')
    .replace(/_+/g, '_')
    .trim()
    .slice(0, STEM_MAX)
    .trim()
  return stem === '' || stem === '_' ? 'SAMPLE' : stem
}

/**
 * A free path in `folder` for a sample called `name`. `taken` holds the names already in the
 * folder; a new name may not share its first 20 characters with any of them, ignoring case,
 * since FAT and the device's display both would.
 */
export function cardFileName(name: string, folder: string, taken: Iterable<string>): string {
  const clash = new Set(
    [...taken].map((existing) => existing.toLowerCase().slice(0, LIMITS.nameDisplayChars)),
  )
  const stem = sanitiseStem(name)
  let candidate = `${stem}${EXTENSION}`
  for (let n = 2; clash.has(candidate.toLowerCase().slice(0, LIMITS.nameDisplayChars)); n++) {
    const suffix = `_${n}`
    candidate = `${stem.slice(0, STEM_MAX - suffix.length)}${suffix}${EXTENSION}`
  }
  return folder === '' ? candidate : `${folder}/${candidate}`
}

const EDIT_SUFFIX = '-edit'

/**
 * The name for an edit of `name`: its stem with `-edit`, shortened so the suffix stays inside the
 * characters the device shows.
 */
export const editedName = (name: string) =>
  `${sanitiseStem(name)
    .slice(0, STEM_MAX - EDIT_SUFFIX.length)
    .trim()}${EDIT_SUFFIX}`

/**
 * The name for piece `index` (from 0) of a loop called `name` (docs/plan/loop-slicing.md §6.2):
 * its stem shortened to leave room for `-01` to `-13`, so every piece of a loop differs in the
 * characters the device shows.
 */
export const sliceName = (name: string, index: number) =>
  `${sanitiseStem(name)
    .slice(0, STEM_MAX - 3)
    .trim()}-${String(index + 1).padStart(2, '0')}`
