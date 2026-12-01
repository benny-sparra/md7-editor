export const LANGUAGE_STORAGE_KEY = 'md7-editor.language'

/**
 * Add a locale here and an importer in `./index.ts` when its resources exist.
 * @public For the language switcher.
 */
export const supportedLocales = ['en-GB'] as const
export type SupportedLocale = (typeof supportedLocales)[number]
export const fallbackLocale: SupportedLocale = 'en-GB'

/**
 * Picks the stored choice if it is still supported, else the first browser language that matches a
 * supported locale exactly or by its base language, else British English.
 */
export function resolveLocale(
  stored: string | null,
  browserLocales: readonly string[],
): SupportedLocale {
  const supported = (value: string) =>
    supportedLocales.find((locale) => locale.toLowerCase() === value.toLowerCase())
  if (stored) {
    const match = supported(stored)
    if (match) return match
  }
  for (const browser of browserLocales) {
    const exact = supported(browser)
    if (exact) return exact
    const base = browser.split('-')[0]!.toLowerCase()
    const byBase = supportedLocales.find((locale) => locale.split('-')[0]!.toLowerCase() === base)
    if (byBase) return byBase
  }
  return fallbackLocale
}
