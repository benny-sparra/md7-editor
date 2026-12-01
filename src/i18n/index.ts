import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import { fallbackLocale, LANGUAGE_STORAGE_KEY, resolveLocale, type SupportedLocale } from './locale'
import enGB, { type TranslationResource } from './locales/en-GB'

/**
 * British English ships with the page. Other locales load on demand: add each one's importer
 * here, e.g. `de: () => import('./locales/de')`.
 */
const lazyLocales: Partial<Record<SupportedLocale, () => Promise<{ default: unknown }>>> = {}

function readStoredLocale() {
  try {
    return globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

function applyDocumentLanguage(locale: string) {
  document.documentElement.lang = locale
  document.title = i18n.t('meta.title')
  document
    .querySelector<HTMLMetaElement>('meta[name="description"]')
    ?.setAttribute('content', i18n.t('meta.description'))
}

async function loadLocale(locale: SupportedLocale) {
  if (i18n.hasResourceBundle(locale, 'translation')) return
  const importer = lazyLocales[locale]
  if (!importer) return
  const resources = (await importer()).default as Record<string, unknown>
  i18n.addResourceBundle(locale, 'translation', resources)
}

/** @public For the language switcher. */
export async function changeLocale(locale: SupportedLocale) {
  await loadLocale(locale)
  await i18n.changeLanguage(locale)
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, locale)
  } catch {
    // Storage may be unavailable (private mode); the choice still applies for this visit.
  }
}

i18n.on('languageChanged', applyDocumentLanguage)

const initialLocale = resolveLocale(readStoredLocale(), globalThis.navigator?.languages ?? [])

export const i18nReady = i18n
  .use(initReactI18next)
  .init({
    resources: { [fallbackLocale]: { translation: enGB } },
    lng: fallbackLocale,
    fallbackLng: fallbackLocale,
    interpolation: { escapeValue: false },
    returnNull: false,
  })
  .then(() => (initialLocale === fallbackLocale ? undefined : changeLocale(initialLocale)))
  .then(() => applyDocumentLanguage(i18n.language))

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: TranslationResource }
  }
}
