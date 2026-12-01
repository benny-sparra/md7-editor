import { describe, expect, it } from 'vitest'

import { resolveLocale } from './locale'

describe('resolveLocale', () => {
  it('prefers a stored supported choice', () => {
    expect(resolveLocale('en-gb', ['fr-FR'])).toBe('en-GB')
  })

  it('matches a browser language by its base language', () => {
    expect(resolveLocale(null, ['en-US'])).toBe('en-GB')
  })

  it('falls back to British English', () => {
    expect(resolveLocale('xx', ['ja-JP'])).toBe('en-GB')
  })
})
