import { describe, expect, it } from 'vitest'

import { resolveLocale } from './locale'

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

  it('falls back to British English', () => {
    expect(resolveLocale('xx', ['ja-JP'])).toBe('en-GB')
  })
})
