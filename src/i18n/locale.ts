export const LANGUAGE_STORAGE_KEY = 'md7-editor.language'

/**
 * Add a locale here, its resources in `./locales/` and an importer in `./index.ts`
 * (`resources.test.ts` checks all three agree).
 */
export const supportedLocales = [
  'en-GB',
  'en-US',
  'fr',
  'es',
  'de',
  'pt-BR',
  'uk',
  'zh-Hans',
] as const
export type SupportedLocale = (typeof supportedLocales)[number]

/** Each language in its own words, so a reader finds theirs whatever the page is set to. */
export const localeNames: Record<SupportedLocale, string> = {
  'en-GB': 'English (UK)',
  'en-US': 'English (US)',
  fr: 'Français',
  es: 'Español',
  de: 'Deutsch',
  'pt-BR': 'Português (Brasil)',
  uk: 'Українська',
  'zh-Hans': '简体中文',
}

export const fallbackLocale: SupportedLocale = 'en-GB'

/** English in any region spells as British English, apart from these US territories. */
const regionalLocales: Record<string, SupportedLocale> = {
  'en-as': 'en-US',
  'en-gu': 'en-US',
  'en-mp': 'en-US',
  'en-ph': 'en-US',
  'en-pr': 'en-US',
  'en-um': 'en-US',
  'en-vi': 'en-US',
}

/**
 * Picks the stored choice if it is still supported, else the first browser language that matches a
 * supported locale exactly, by region or by its base language, else British English.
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
    const exact = supported(browser) ?? regionalLocales[browser.toLowerCase()]
    if (exact) return exact
    const base = browser.split('-')[0]!.toLowerCase()
    const byBase = supportedLocales.find((locale) => locale.split('-')[0]!.toLowerCase() === base)
    if (byBase) return byBase
  }
  return fallbackLocale
}
