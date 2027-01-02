/** The user's own names for factory patches. The MD-7 goes on showing its own. */

/** As many characters as a name can have. */
export const PATCH_NAME_MAX = 40

/** A name as it's kept: on one line, with no space round it, and no longer than it can be. */
export const tidyPatchName = (text: string) =>
  text.replace(/\s+/g, ' ').trim().slice(0, PATCH_NAME_MAX).trim()
