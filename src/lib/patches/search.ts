import { SLOT_MAX } from '@/lib/card/types'
import { FACTORY_PATCHES, type FactoryPatch, type PatchBank } from './factory'

/** i18n label keys for the factory banks. */
export const PATCH_BANK_LABEL_KEYS: Readonly<Record<PatchBank, string>> = {
  juno106: 'patches.bank.juno106',
  dx7: 'patches.bank.dx7',
  piano: 'patches.bank.piano',
  amyboard: 'patches.bank.amyboard',
}

export interface PatchSearchOptions {
  /** Only return patches from this bank. */
  readonly bank?: PatchBank
  /** The user's tags for a patch, searched as well as its name. */
  readonly tagsOf?: (index: number) => readonly string[]
}

/**
 * Finds factory patches whose name or tags contain every whitespace-separated word of `query`
 * (case-insensitive). A word made only of digits also matches the patch index exactly, so "42"
 * finds patch #42. An empty query returns every patch (in the bank, if one is given), in index
 * order.
 */
export function searchPatches(query: string, options: PatchSearchOptions = {}): FactoryPatch[] {
  const matches = patchMatcher(query)
  return FACTORY_PATCHES.filter(
    (patch) =>
      (!options.bank || patch.bank === options.bank) &&
      matches(patch.index, patch.name, ...(options.tagsOf?.(patch.index) ?? [])),
  )
}

/**
 * The search rule as a test, for patches that aren't factory ones (user patches 258–359): every
 * word of `query` must appear in one of `texts`, or be the patch number itself.
 */
export function patchMatcher(
  query: string,
): (index: number, ...texts: readonly (string | null | undefined)[]) => boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return (index, ...texts) => {
    const haystack = texts.filter(Boolean).map((text) => text!.toLowerCase())
    return words.every(
      (word) => word === String(index) || haystack.some((text) => text.includes(word)),
    )
  }
}

/**
 * How many M0 clicks from patch 0 reach the patch at `index` (the "Disc position"): factory
 * patches 0–257, then user patches 258–359.
 *
 * Assumption: in the patch browser M0 runs in fine-detent mode where one click moves exactly one
 * slot, clamped to 0..359 without wrapping (ref 05 §2.1, `mode_sfx.c:117-138`). Starting from
 * patch 0, the click count is therefore the patch index itself.
 */
export function discClicksFromZero(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index > SLOT_MAX) {
    throw new RangeError(`patch index out of range: ${index}`)
  }
  return index
}
