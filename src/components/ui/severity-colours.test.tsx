import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Badge, Notice } from './controls'

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// The tokens themselves are checked in a real browser: e2e/card.e2e.ts.
describe('severity colours', () => {
  it('colour badges and notices by tone', () => {
    render(
      <>
        <Badge tone="error">E</Badge>
        <Badge tone="warning">W</Badge>
        <Notice tone="info">I</Notice>
      </>,
    )
    expect(screen.getByText('E').className).toMatch(/\bborder-error\/50 text-error\b/)
    expect(screen.getByText('W').className).toMatch(/\bborder-warning\/50 text-warning\b/)
    expect(screen.getByText('I').closest('[class*="text-info"]')).not.toBeNull()
  })

  it('aren’t written as raw Tailwind palette colours anywhere in the app', () => {
    const offenders = Object.entries(sources)
      .filter(([, text]) => /\b(?:text|border|bg)-(?:red|amber|sky)-\d{2,3}\b/.test(text))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})
