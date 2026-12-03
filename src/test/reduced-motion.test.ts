import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** Class tokens in the app's sources, with their variants. */
const classTokens = Object.entries(sources).flatMap(([path, text]) =>
  [...text.matchAll(/[\w:[\]()-]*(?:animate-|transition-\[)[\w[\],()-]*/g)].map(([token]) => ({
    path,
    token,
  })),
)

// With reduced motion requested (WCAG 2.3.3), nothing moves: animations only play under
// `motion-safe:`, and transitions of position or size snap under `motion-reduce:transition-none`.
describe('reduced motion', () => {
  it('plays animations only when motion is allowed', () => {
    const offenders = classTokens
      .filter(({ token }) => /(?:^|:)animate-/.test(token) && !token.startsWith('motion-safe:'))
      .map(({ path, token }) => `${path}: ${token}`)
    expect(offenders).toEqual([])
  })

  it('snaps moving transitions when reduced motion is requested', () => {
    const moving = Object.entries(sources).filter(([, text]) => /\btransition-\[/.test(text))
    const offenders = moving
      .filter(([, text]) => !text.includes('motion-reduce:transition-none'))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})
