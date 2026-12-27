import { describe, expect, it } from 'vitest'

import { supportedLocales } from './locale'
import enGB from './locales/en-GB'

type Strings = { [key: string]: string | Strings }

const resources = new Map(
  Object.entries(
    import.meta.glob<Strings>('./locales/*.ts', { eager: true, import: 'default' }),
  ).map(([path, strings]) => [path.replace(/^\.\/locales\/(.+)\.ts$/, '$1'), strings]),
)

/** Locales that hold only the strings they change and read the rest from British English. */
const overrideLocales = new Set(['en-US'])

function flatten(value: Strings, prefix = ''): [string, string][] {
  return Object.entries(value).flatMap(([key, child]): [string, string][] => {
    const path = prefix ? `${prefix}.${key}` : key
    return typeof child === 'string' ? [[path, child]] : flatten(child, path)
  })
}

const english = new Map(flatten(enGB))
const pluralSuffix = /_(zero|one|two|few|many|other)$/

/**
 * English's keys, with each plural in the forms `locale` counts in (`_few`, `_many` and so on). A
 * `_zero` form is i18next's own extra for a count of 0 in any language, so it carries over as is.
 * French, Spanish and Portuguese keep `_many` for whole millions, which nothing here counts to.
 */
function expectedKeys(locale: string) {
  const forms = new Intl.PluralRules(locale)
    .resolvedOptions()
    .pluralCategories.filter((form) => form !== 'many' || !/^(fr|es|pt)\b/.test(locale))
  const keys = new Set<string>()
  for (const key of english.keys()) {
    const base = key.replace(pluralSuffix, '')
    if (base === key || key.endsWith('_zero')) keys.add(key)
    else for (const form of forms) keys.add(`${base}_${form}`)
  }
  return [...keys].sort()
}

const placeholders = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)[^}]*\}\}/g)].map(([, name]) => name).sort()

/**
 * The placeholders a translated key may use. A plural is given the values any of English's forms
 * use, and its count: Ukrainian's `_one` is also 21 and 31, so it shows a number English leaves out.
 */
function allowedPlaceholders(key: string) {
  if (!pluralSuffix.test(key)) return placeholders(english.get(key) ?? '')
  const base = key.replace(pluralSuffix, '')
  const forms = [...english].filter(([other]) => other.replace(pluralSuffix, '') === base)
  return ['count', ...forms.flatMap(([, text]) => placeholders(text))]
}

/** Words a reader sees, leaving out interpolated values. */
const words = (text: string) => text.replace(/\{\{[^}]*\}\}/g, '').match(/\p{L}{2,}/gu)?.length ?? 0

const translations = [...resources].filter(([locale]) => locale !== 'en-GB')

describe('translation resources', () => {
  it('has resources for exactly the supported locales', () => {
    expect([...resources.keys()].sort()).toEqual([...supportedLocales].sort())
  })

  it('gives every complete locale every English key, in its own plural forms', () => {
    for (const [locale, strings] of translations) {
      if (overrideLocales.has(locale)) continue
      const keys = flatten(strings).map(([key]) => key)
      expect(keys.sort(), `${locale} keys`).toEqual(expectedKeys(locale))
    }
  })

  it('counts plurals in each language’s own forms', () => {
    const plural = [...english.keys()].find((key) => key.endsWith('_other'))!.replace(/_other$/, '')

    expect(expectedKeys('en-GB')).toEqual([...english.keys()].sort())
    expect(expectedKeys('uk')).toEqual(
      expect.arrayContaining([`${plural}_one`, `${plural}_few`, `${plural}_many`]),
    )
    expect(expectedKeys('zh-Hans')).toContain(`${plural}_other`)
    expect(expectedKeys('zh-Hans')).not.toContain(`${plural}_one`)
  })

  it('overrides only strings British English has, each with different text', () => {
    for (const locale of overrideLocales) {
      const strings = flatten(resources.get(locale)!)
      expect(
        strings.filter(([key]) => !english.has(key)).map(([key]) => key),
        `${locale} keys English doesn’t have`,
      ).toEqual([])
      expect(
        strings.filter(([key, text]) => english.get(key) === text).map(([key]) => key),
        `${locale} keys with English’s own text`,
      ).toEqual([])
    }
  })

  // A placeholder English doesn't pass renders as `{{name}}`; one dropped from a sentence loses a
  // value the reader needs. A plural form may leave out the count, as in “one sample”.
  it('uses the placeholders English uses', () => {
    for (const [locale, strings] of translations) {
      const wrong = flatten(strings)
        .filter(([key, text]) => {
          const expected = allowedPlaceholders(key)
          const used = placeholders(text)
          return pluralSuffix.test(key)
            ? used.some((name) => !expected.includes(name))
            : used.join() !== expected.join()
        })
        .map(([key]) => key)
      expect(wrong, `${locale} placeholders`).toEqual([])
    }
  })

  // Names, units and terms such as “Delay” can match English. A whole sentence that does was
  // never translated.
  it('translates every sentence', () => {
    for (const [locale, strings] of translations) {
      if (overrideLocales.has(locale)) continue
      const copied = flatten(strings)
        .filter(([key, text]) => english.get(key) === text && words(text) > 4)
        .map(([key]) => key)
      expect(copied, `${locale} strings left in English`).toEqual([])
    }
  })

  it('gives American English its own spelling of every British English word', () => {
    const british =
      /(favourit|colour|behaviour|centre|catalogue|analogue|dialogue|licence|grey|organis|recognis|normalis|minimis|maximis|randomis|initialis|customis|optimis|visualis|synthesis[ei]|analys(e|ed|ing)\b|travell|cancell|labell|modell|programme\b)/i
    const american = new Map(flatten(resources.get('en-US')!))
    // Interpolation names such as {{colour}} are code, not text a reader sees.
    const shown = (text: string) => text.replace(/\{\{[^}]*\}\}/g, '')

    const unchanged = [...english]
      .filter(([key, text]) => british.test(shown(american.get(key) ?? text)))
      .map(([key]) => key)

    expect(unchanged).toEqual([])
  })
})
