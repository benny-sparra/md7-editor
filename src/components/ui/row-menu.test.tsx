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
})
