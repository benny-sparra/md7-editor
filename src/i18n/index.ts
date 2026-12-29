import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import { fallbackLocale, LANGUAGE_STORAGE_KEY, resolveLocale, type SupportedLocale } from './locale'
import enGB, { type TranslationResource } from './locales/en-GB'

type LocaleImporter = () => Promise<{ default: Record<string, unknown> }>
type LazyLocale = Exclude<SupportedLocale, 'en-GB'>

/**
 * British English ships with the page. Other locales load on demand: every supported locale needs
 * an importer here.
 */
const lazyLocales: Record<LazyLocale, LocaleImporter> = {
  'en-US': () => import('./locales/en-US'),
  fr: () => import('./locales/fr'),
  es: () => import('./locales/es'),
  de: () => import('./locales/de'),
  'pt-BR': () => import('./locales/pt-BR'),
  uk: () => import('./locales/uk'),
  'zh-Hans': () => import('./locales/zh-Hans'),
}

function readStoredLocale() {
  try {
    return globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

function applyDocumentLanguage(locale: string) {
  // The build draws each screen's first frame without a page (src/prerender.tsx).
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
  document.title = i18n.t('meta.title')
  document
    .querySelector<HTMLMetaElement>('meta[name="description"]')
    ?.setAttribute('content', i18n.t('meta.description'))
}

/** Loads and switches languages on `instance`. The importers are a parameter for the tests. */
export function createLocaleSwitcher(
  instance: typeof i18n,
  importers: Record<LazyLocale, LocaleImporter> = lazyLocales,
) {
  let latestRequest = 0

  /**
   * Shows `locale` once its strings are here. Returns false, leaving the language as it was, when
   * they can't be loaded or another language was asked for in the meantime.
   */
  const show = async (locale: SupportedLocale) => {
    const request = ++latestRequest
    if (locale !== 'en-GB' && !instance.hasResourceBundle(locale, 'translation')) {
      try {
        const resources = (await importers[locale]()).default
        instance.addResourceBundle(locale, 'translation', resources)
      } catch {
        return false
      }
    }
    if (request !== latestRequest) return false
    await instance.changeLanguage(locale)
    return true
  }

  /** Shows the language the reader chose and keeps the choice for their next visit. */
  const change = async (locale: SupportedLocale) => {
    if (!(await show(locale))) return false
    try {
      globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, locale)
    } catch {
      // Storage may be unavailable (private mode); the choice still applies for this visit.
    }
    return true
  }

  return { show, change }
}

const switcher = createLocaleSwitcher(i18n)
export const changeLocale = switcher.change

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
  .then(() => (initialLocale === fallbackLocale ? undefined : switcher.show(initialLocale)))
  .then(() => applyDocumentLanguage(i18n.language))

declare module 'i18next' {
  interface CustomTypeOptions {
    resources: { translation: TranslationResource }
  }
}
