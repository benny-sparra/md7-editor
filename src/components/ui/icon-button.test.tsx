import { fireEvent, render, screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { IconButton } from './icon-button'

describe('IconButton', () => {
  it('names the button and shows the same label as a tooltip on focus', async () => {
    const onClick = vi.fn()
    render(<IconButton label="Clear slot 258" icon={<svg aria-hidden />} onClick={onClick} />)
    const button = screen.getByRole('button', { name: 'Clear slot 258' })
    const tip = screen.getByText('Clear slot 258')
    expect(tip.getAttribute('popover')).toBe('manual')
    expect(tip.getAttribute('aria-hidden')).toBe('true')

    // jsdom has no popover API.
    const togglePopover = vi.fn()
    tip.togglePopover = togglePopover
    await userEvent.tab()
    expect(document.activeElement).toBe(button)
    expect(togglePopover).toHaveBeenLastCalledWith(true)

    fireEvent.keyDown(button, { key: 'Escape' })
    expect(togglePopover).toHaveBeenLastCalledWith(false)

    await userEvent.keyboard('{Enter}')
    expect(onClick).toHaveBeenCalledOnce()
  })
})
