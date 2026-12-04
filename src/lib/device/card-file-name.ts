/**
 * Names for samples copied onto the card (docs/v1-spec.md §5.2): ASCII `[A-Za-z0-9 _-]`, short
 * enough that the device's 20-character display tells them apart (ref 06 §3), and unique in their
 * folder.
 */
import { LIMITS } from '@/lib/card/types'

const EXTENSION = '.wav'
/** Room for the extension inside the characters the device shows. */
const STEM_MAX = LIMITS.nameDisplayChars - EXTENSION.length

/** A number at the end of a name, after a space, `_` or `-`: what tells `Kick 01` from `Kick 02`. */
const TRAILING_NUMBER = /[ _-]\d+$/

/**
 * `stem` cut to `max` characters. A trailing number is kept and the part before it shortened, so a
 * batch of long names that differ only in their number stay told apart.
 */
function cut(stem: string, max: number): string {
  if (stem.length <= max) return stem
  const tail = TRAILING_NUMBER.exec(stem)?.[0] ?? ''
  const head = stem.slice(0, stem.length - tail.length)
  // Only when some of the head is left to read; a huge number is just cut like any other text.
  if (tail === '' || tail.length > max / 2) return stem.slice(0, max).trim()
  return `${head.slice(0, max - tail.length).trimEnd()}${tail}`
}

/** `name` without its extension, cut down to the characters the spec allows. */
export function sanitiseStem(name: string): string {
  const clean = name
    .replace(/\.[^./]*$/, '')
    .normalize('NFKD')
    // Accents split off by NFKD go, so `é` becomes `e`.
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 _-]+/g, '_')
    .replace(/_+/g, '_')
    .trim()
  const stem = cut(clean, STEM_MAX).trim()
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
    candidate = `${cut(stem, STEM_MAX - suffix.length).trim()}${suffix}${EXTENSION}`
  }
  return folder === '' ? candidate : `${folder}/${candidate}`
}

/**
 * The folder new samples go in: `base` while it has room under the device's listing limit, then
 * `base-2`, `base-3` and so on, the first with room. `taken` holds the card paths already used;
 * each file or subfolder directly inside a folder counts as one entry, ignoring case.
 */
export function sampleFolder(taken: Iterable<string>, base = 'samples'): string {
  const entries = new Map<string, Set<string>>()
  for (const path of taken) {
    const lower = path.toLowerCase()
    const slash = lower.indexOf('/')
    if (slash === -1) continue
    const folder = lower.slice(0, slash)
    const child = lower.slice(slash + 1).split('/')[0]
    entries.set(folder, (entries.get(folder) ?? new Set()).add(child))
  }
  for (let n = 1; ; n++) {
    const folder = n === 1 ? base : `${base}-${n}`
    if ((entries.get(folder.toLowerCase())?.size ?? 0) < LIMITS.folderMaxEntries) return folder
  }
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
