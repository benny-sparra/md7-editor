import { describe, expect, it } from 'vitest'

import { localeNames, resolveLocale, supportedLocales } from './locale'

describe('resolveLocale', () => {
  it('prefers a stored supported choice', () => {
    expect(resolveLocale('en-gb', ['fr-FR'])).toBe('en-GB')
    expect(resolveLocale('en-US', ['en-GB'])).toBe('en-US')
  })

  it('matches a browser language exactly', () => {
    expect(resolveLocale(null, ['en-US'])).toBe('en-US')
    expect(resolveLocale(null, ['en-GB', 'en-US'])).toBe('en-GB')
  })

  it('reads American English in US territories', () => {
    expect(resolveLocale(null, ['en-PR'])).toBe('en-US')
  })

  it('matches other English regions to British English by base language', () => {
    expect(resolveLocale(null, ['en-AU'])).toBe('en-GB')
    expect(resolveLocale(null, ['en'])).toBe('en-GB')
  })

  it.each([
    ['fr-CA', 'fr'],
    ['es-MX', 'es'],
    ['de-AT', 'de'],
    ['pt-PT', 'pt-BR'],
    ['pt', 'pt-BR'],
    ['uk-UA', 'uk'],
    ['zh-CN', 'zh-Hans'],
    ['zh-TW', 'zh-Hans'],
    ['zh-Hant-HK', 'zh-Hans'],
  ])('matches %s to %s', (browser, locale) => {
    expect(resolveLocale(null, [browser])).toBe(locale)
  })

  it('takes the first browser language it supports', () => {
    expect(resolveLocale(null, ['ja-JP', 'de-DE', 'en-US'])).toBe('de')
  })

  it('names every language differently', () => {
    expect(new Set(supportedLocales.map((locale) => localeNames[locale])).size).toBe(
      supportedLocales.length,
    )
  })

  it('falls back to British English', () => {
    expect(resolveLocale('xx', ['ja-JP'])).toBe('en-GB')
  })
})
