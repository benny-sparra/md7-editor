import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RowMenu } from './row-menu'

describe('RowMenu', () => {
  afterEach(cleanup)

  function renderMenu() {
    const trim = vi.fn()
    const clear = vi.fn()
    render(
      <RowMenu
        label="Slot 258 actions"
        items={[
          { label: 'Trim and tune…', onSelect: trim },
          { label: 'Replace file…', onSelect: vi.fn() },
          { label: 'Clear slot', onSelect: clear },
        ]}
      />,
    )
    return { trim, clear, trigger: screen.getByRole('button', { name: 'Slot 258 actions' }) }
  }

  it('opens a named menu of text actions from the kebab', async () => {
    const user = userEvent.setup()
    const { trigger, trim } = renderMenu()
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu')
    expect(screen.queryByRole('menu')).toBeNull()

    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const menu = screen.getByRole('menu', { name: 'Slot 258 actions' })
    expect(menu.getAttribute('id')).toBe(trigger.getAttribute('aria-controls'))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Trim and tune…',
      'Replace file…',
      'Clear slot',
    ])

    await user.click(screen.getByRole('menuitem', { name: 'Trim and tune…' }))
    expect(trim).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('closes, and stays closed, when the trigger is pressed again', async () => {
    const user = userEvent.setup()
    const { trigger } = renderMenu()
    await user.click(trigger)
    // The browser focuses the first item on opening; jsdom has no popover to do it.
    screen.getAllByRole('menuitem')[0]!.focus()

    await user.click(trigger)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('moves through the items with the arrow keys, Home and End, and Escape returns focus', async () => {
    const user = userEvent.setup()
    const { trigger, clear } = renderMenu()
    await user.click(trigger)
    const items = screen.getAllByRole('menuitem')
    items[0]!.focus()

    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(items[1])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(items[2])
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(items[0])
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(items[2])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(items[0])

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    await user.click(trigger)
    screen.getAllByRole('menuitem')[2]!.focus()
    await user.keyboard('{Enter}')
    expect(clear).toHaveBeenCalledOnce()
  })

  it('keeps a disabled item in reach, saying why, and does nothing when it is chosen', async () => {
    const user = userEvent.setup()
    const fromCard = vi.fn()
    render(
      <RowMenu
        label="More ways to make a set"
        icon={<span aria-hidden>v</span>}
        items={[
          {
            label: 'New set from card',
            onSelect: fromCard,
            disabled: true,
            description: 'Use Chrome or Edge to edit a card',
          },
          { label: 'New set from zip', onSelect: vi.fn() },
        ]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'More ways to make a set' }))
    const item = screen.getByRole('menuitem', { name: 'New set from card' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Use Chrome or Edge to edit a card',
    )
    item.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'New set from zip' }))
    await user.click(item)
    expect(fromCard).not.toHaveBeenCalled()
    expect(screen.getByRole('menu')).toBeTruthy()
  })
})
