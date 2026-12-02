import { FACTORY_PATCHES, type FactoryPatch, type PatchBank } from './factory'

/** i18n label keys for the factory banks. */
export const PATCH_BANK_LABEL_KEYS: Readonly<Record<PatchBank, string>> = {
  juno6: 'patches.bank.juno6',
  dx7: 'patches.bank.dx7',
  piano: 'patches.bank.piano',
  amyboard: 'patches.bank.amyboard',
}

export interface PatchSearchOptions {
  /** Only return patches from this bank. */
  readonly bank?: PatchBank
}

/**
 * Finds factory patches whose name contains every whitespace-separated word of `query`
 * (case-insensitive). A word made only of digits also matches the patch index exactly, so "42"
 * finds patch #42. An empty query returns every patch (in the bank, if one is given), in index
 * order.
 */
export function searchPatches(query: string, options: PatchSearchOptions = {}): FactoryPatch[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return FACTORY_PATCHES.filter((patch) => {
    if (options.bank && patch.bank !== options.bank) return false
    const name = patch.name.toLowerCase()
    return words.every((word) => name.includes(word) || word === String(patch.index))
  })
}

/**
 * How many M0 clicks from patch 0 reach the factory patch at `index` (the "Disc position").
 *
 * Assumption: in the patch browser M0 runs in fine-detent mode where one click moves exactly one
 * slot, clamped to 0..359 without wrapping (ref 05 §2.1, `mode_sfx.c:117-138`). Starting from
 * patch 0, the click count is therefore the patch index itself.
 */
export function discClicksFromZero(index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= FACTORY_PATCHES.length) {
    throw new RangeError(`factory patch index out of range: ${index}`)
  }
  return index
}
