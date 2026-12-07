/**
 * Suggesting a sample's role from its name and folders (docs/plan/tagging.md §5). The word table
 * is the whole rule: names are split into words, and the first role, in `PRIORITY` order, that one
 * of the words names is the suggestion. A suggestion is only offered; the user confirms it.
 */
import type { LibrarySample, SampleRole } from './types'

/** Words that name a hi-hat without saying whether it is open. */
const HAT = new Set(['hat', 'hats', 'hh', 'hihat', 'hihats'])

/** Words for each role, lower case. Hats and the kick's two-word forms are in `rolesOf`. */
const WORDS: Readonly<Record<SampleRole, readonly string[]>> = {
  kick: ['kick', 'kik', 'kck', 'bd', 'bassdrum'],
  snare: ['snare', 'snr', 'sd'],
  rim: ['rim', 'rimshot', 'rs', 'sidestick', 'stick'],
  clap: ['clap', 'clp', 'cp'],
  'open-hat': ['ohh', 'oh', 'openhat'],
  'closed-hat': ['chh', 'ch', 'closedhat'],
  tom: ['tom', 'tm', 'lt', 'mt', 'ht'],
  cymbal: ['cymbal', 'crash', 'ride', 'cy', 'cr', 'rd', 'splash', 'china'],
  perc: ['perc', 'shaker', 'conga', 'bongo', 'cowbell', 'cb', 'tamb', 'clave', 'wood'],
  bass: ['bass', 'sub'],
  synth: ['synth', 'stab', 'chord', 'pad', 'lead', 'pluck'],
  vox: ['vox', 'vocal', 'voice', 'chant'],
  fx: ['fx', 'sfx', 'riser', 'impact', 'noise', 'sweep'],
}

/** When a name has words for two roles, the earlier one here wins: `Sub Kick` is a kick. */
const PRIORITY: readonly SampleRole[] = [
  'kick',
  'snare',
  'rim',
  'clap',
  'open-hat',
  'closed-hat',
  'tom',
  'cymbal',
  'perc',
  'bass',
  'synth',
  'vox',
  'fx',
]

const ROLE_OF_WORD = new Map<string, SampleRole>(
  Object.entries(WORDS).flatMap(([role, words]) =>
    words.map((word) => [word, role as SampleRole] as const),
  ),
)

/**
 * The words in a file or folder name, lower case: split at anything that isn't a letter or a
 * digit, between letters and digits, and at camelCase (`OpenHat`, `HHOpen`). The extension goes.
 */
export function nameWords(name: string): string[] {
  return name
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu, ' ')
    .replace(/(?<=\p{L})(?=\d)|(?<=\d)(?=\p{L})/gu, ' ')
    .toLocaleLowerCase('en')
    .split(/[^\p{L}\d]+/u)
    .filter((word) => word !== '')
}

/** The table's own spelling of `word`, trying it without a plural `s` (`Kicks`, `Toms`). */
function known(word: string): string {
  if (ROLE_OF_WORD.has(word) || HAT.has(word) || word === 'open' || word === 'drum') return word
  return word.endsWith('s') ? word.slice(0, -1) : word
}

/** Every role the words name, before choosing between them. */
function rolesOf(rawWords: readonly string[]): Set<SampleRole> {
  const words = rawWords.map(known)
  const roles = new Set<SampleRole>()
  const hat = words.some((word) => HAT.has(word))
  for (const word of words) {
    const role = ROLE_OF_WORD.get(word)
    if (role) roles.add(role)
  }
  if (hat) roles.add(words.includes('open') ? 'open-hat' : 'closed-hat')
  // `Bass Drum` is a kick; `Sub` and `Bass` next to `drum` don't make it a bass.
  if (words.includes('drum') && (words.includes('bass') || words.includes('sub'))) {
    roles.add('kick')
    roles.delete('bass')
  }
  return roles
}

/** The role one name's words suggest, if any. */
function roleOfName(name: string): SampleRole | undefined {
  const roles = rolesOf(nameWords(name))
  return PRIORITY.find((role) => roles.has(role))
}

/**
 * The role a sample called `name`, in `folders` (outermost first), suggests. The name wins; then
 * the nearest folder with a role word (`Kicks/` suggests kick). No match, no suggestion.
 */
export function suggestRole(name: string, folders: readonly string[] = []): SampleRole | undefined {
  const fromName = roleOfName(name)
  if (fromName) return fromName
  for (let index = folders.length - 1; index >= 0; index--) {
    const fromFolder = roleOfName(folders[index])
    if (fromFolder) return fromFolder
  }
  return undefined
}

/**
 * The role to offer a Library sample that has none: from its name, else its original file name,
 * else its tags, which hold the folders it was imported from. Undefined once it has a role.
 */
export function suggestSampleRole(
  sample: Pick<LibrarySample, 'name' | 'source' | 'tags' | 'role'>,
): SampleRole | undefined {
  if (sample.role) return undefined
  return suggestRole(sample.name) ?? suggestRole(sample.source.fileName, sample.tags)
}
