/**
 * Set names and the zip file names they travel under (docs/plan/set-zip-import.md §3), so a Set
 * exported and imported again keeps its name.
 */

/** Where the example kit's samples go on a card, which is how its Set is told from the user's. */
export const STARTER_FOLDER = 'kits/starter/'

/** The name a zip gives the Set it holds: its file name without `.zip`, trimmed. */
export function setNameFromFile(fileName: string): string {
  return fileName.replace(/\.zip$/i, '').trim()
}

/** `name`, or `name (2)`, `name (3)`… the first no Set in `taken` has, ignoring case. */
export function uniqueSetName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((item) => item.toLowerCase()))
  let candidate = name
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${name} (${n})`
  return candidate
}

/**
 * The file name a Set exports under: its whole name with only the characters file systems refuse
 * replaced, and no trailing dots or spaces, which Windows drops.
 */
export function setZipFileName(name: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what it removes
  const safe = name.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/, '')
  return `${safe.trim() || 'set'}.zip`
}
