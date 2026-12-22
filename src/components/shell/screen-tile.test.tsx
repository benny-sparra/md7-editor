import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '@/i18n'
import { ScreenTile } from './screen-tile'

afterEach(cleanup)

describe('ScreenTile', () => {
  it('is a toggle named by its caption, worked from the keyboard', async () => {
    const onToggle = vi.fn()
    const { rerender } = render(<ScreenTile open={false} onToggle={onToggle} />)
    const tile = screen.getByRole('button', { name: 'MD-7 Screen', pressed: false })

    const user = userEvent.setup()
    await user.tab()
    expect(document.activeElement).toBe(tile)
    await user.keyboard('{Enter}')
    expect(onToggle).toHaveBeenCalledOnce()

    rerender(<ScreenTile open onToggle={onToggle} />)
    expect(tile.getAttribute('aria-pressed')).toBe('true')
  })

  it('hides its picture from assistive technology', () => {
    const { container } = render(<ScreenTile open={false} onToggle={() => {}} />)
    const pictures = [...container.querySelectorAll('svg')]
    expect(pictures.length).toBeGreaterThan(0)
    expect(pictures.every((picture) => picture.getAttribute('aria-hidden') === 'true')).toBe(true)
  })
})
