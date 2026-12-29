import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import '@/i18n'
import { expectNoAxeViolations } from '@/test/accessibility'
import { LoadBoundary } from './load-boundary'

function Broken(): never {
  throw new TypeError('Failed to fetch dynamically imported module')
}

beforeEach(() => {
  // React reports what the boundary caught.
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('LoadBoundary', () => {
  it('says so in place of what failed, with a way to reload', async () => {
    render(
      <main>
        <p>The rest of the page</p>
        <LoadBoundary>
          <Broken />
        </LoadBoundary>
      </main>,
    )
    expect(screen.getByRole('alert').textContent).toContain('This part of the editor didn’t open')
    expect(screen.getByText('The rest of the page')).toBeTruthy()
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reload' }))
    await expectNoAxeViolations()
  })

  it('tries again on another screen, and not before', () => {
    const { rerender } = render(
      <LoadBoundary resetKey="kit">
        <Broken />
      </LoadBoundary>,
    )
    rerender(
      <LoadBoundary resetKey="kit">
        <p>Pads</p>
      </LoadBoundary>,
    )
    expect(screen.queryByText('Pads')).toBeNull()
    rerender(
      <LoadBoundary resetKey="home">
        <p>Home</p>
      </LoadBoundary>,
    )
    expect(screen.getByText('Home')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('floats the message for a window', () => {
    render(
      <LoadBoundary floating>
        <Broken />
      </LoadBoundary>,
    )
    expect(screen.getByRole('alert').textContent).toContain('This part of the editor didn’t open')
  })
})
