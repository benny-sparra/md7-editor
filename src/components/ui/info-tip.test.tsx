import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { InfoTip } from './info-tip'

/** Stands in for the popover API jsdom lacks, and says whether the note is open. */
function stubPopover(note: HTMLElement) {
  let open = false
  note.togglePopover = (options) => {
    open = typeof options === 'object' ? (options.force ?? !open) : (options ?? !open)
    return open
  }
  vi.spyOn(note, 'matches').mockImplementation((selector) => selector === ':popover-open' && open)
  return () => open
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('InfoTip', () => {
  it('links an info button to a popover note', () => {
    render(<InfoTip label="About this">Read me once</InfoTip>)
    const button = screen.getByRole('button', { name: 'About this' })
    const note = screen.getByText('Read me once')
    expect(note.getAttribute('popover')).toBe('auto')
    expect(button.getAttribute('popovertarget')).toBe(note.id)
  })

  it('with hover, opens on a tap and closes on the next', async () => {
    const user = userEvent.setup()
    render(
      <InfoTip hover label="About this">
        Read me once
      </InfoTip>,
    )
    const button = screen.getByRole('button', { name: 'About this' })
    const isOpen = stubPopover(screen.getByText('Read me once'))
    const tap = () => user.pointer({ keys: '[TouchA]', target: button })

    await tap()
    expect(isOpen()).toBe(true)
    await tap()
    expect(isOpen()).toBe(false)
    await tap()
    expect(isOpen()).toBe(true)
  })

  it('with hover, stays open when a mouse or the keyboard presses the button', async () => {
    const user = userEvent.setup()
    render(
      <InfoTip hover label="About this">
        Read me once
      </InfoTip>,
    )
    const button = screen.getByRole('button', { name: 'About this' })
    const isOpen = stubPopover(screen.getByText('Read me once'))

    await user.click(button)
    await user.click(button)
    expect(isOpen()).toBe(true)
    await user.keyboard('{Enter}')
    expect(isOpen()).toBe(true)
  })
})
