import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Dialog, type DialogProps } from './dialog'

afterEach(cleanup)

function renderDialog(props: Partial<DialogProps> = {}) {
  const onClose = vi.fn()
  render(
    <Dialog title="Rename set" onClose={onClose} {...props}>
      <input aria-label="Name" />
    </Dialog>,
  )
  return { onClose, dialog: screen.getByRole('dialog', { name: 'Rename set' }) }
}

describe('Dialog', () => {
  it('opens on mount, named from its title, with a close button', () => {
    const { dialog } = renderDialog()
    expect(dialog.hasAttribute('open')).toBe(true)
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('keeps the title bar and footer outside the scrolling body', () => {
    renderDialog({ footer: <button type="button">Save</button> })
    const body = screen.getByRole('textbox', { name: 'Name' }).closest('.overflow-y-auto')
    expect(body).toBeTruthy()
    expect(body?.contains(screen.getByRole('button', { name: 'Close' }))).toBe(false)
    expect(body?.contains(screen.getByRole('button', { name: 'Save' }))).toBe(false)
  })

  it('ignores Escape meant for a dialog inside it', () => {
    const onDismiss = vi.fn()
    render(
      <Dialog title="Edit sample" onDismiss={onDismiss} onClose={() => {}}>
        <Dialog title="Gain" onClose={() => {}}>
          <input aria-label="Amount" />
        </Dialog>
      </Dialog>,
    )
    fireEvent(
      screen.getByRole('dialog', { name: 'Gain' }),
      new Event('cancel', { bubbles: false, cancelable: true }),
    )
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('closes from the close button', async () => {
    const user = userEvent.setup()
    const { onClose, dialog } = renderDialog()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(dialog.hasAttribute('open')).toBe(false)
  })

  it('reports a close from the close button once, though the browser fires close too', async () => {
    const user = userEvent.setup()
    const { onClose, dialog } = renderDialog()
    // As a browser does: close() takes the open attribute away and fires close.
    Object.assign(dialog, {
      close() {
        dialog.removeAttribute('open')
        dialog.dispatchEvent(new Event('close'))
      },
    })
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('focuses the close button first when asked', () => {
    renderDialog({ initialFocus: 'close', closeLabel: 'Keep editing' })
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep editing' }))
  })

  it('focuses an element inside first when given one', () => {
    function WithField() {
      const field = useRef<HTMLInputElement>(null)
      return (
        <Dialog title="Rename set" initialFocus={field} onClose={() => {}}>
          <input ref={field} aria-label="Name" />
        </Dialog>
      )
    }
    render(<WithField />)
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' }))
  })

  it('asks the owner instead of closing when it has onDismiss', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()
    const { onClose, dialog } = renderDialog({ onDismiss })
    await user.click(screen.getByRole('button', { name: 'Close' }))
    const escape = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(escape)
    expect(onDismiss).toHaveBeenCalledTimes(2)
    expect(escape.defaultPrevented).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    expect(dialog.hasAttribute('open')).toBe(true)
  })

  it('stays open while it is not dismissible, and says so on the close button', () => {
    const { onClose, dialog } = renderDialog({ dismissible: false })
    const close = screen.getByRole('button', { name: 'Close' })
    expect(close).toHaveProperty('disabled', true)
    const escape = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('reports a close from the browser, such as Escape', () => {
    const { onClose, dialog } = renderDialog()
    dialog.removeAttribute('open')
    fireEvent(dialog, new Event('close'))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('opens and closes with its open prop', async () => {
    const user = userEvent.setup()
    function Toggle() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          <Dialog open={open} title="Log" onClose={() => setOpen(false)}>
            <p>Body</p>
          </Dialog>
        </>
      )
    }
    render(<Toggle />)
    const dialog = screen.getByRole('dialog', { hidden: true })
    expect(dialog.hasAttribute('open')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Open' }))
    expect(dialog.hasAttribute('open')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(dialog.hasAttribute('open')).toBe(false)
  })

  it('shows the aside in the title bar', () => {
    renderDialog({ aside: <span>12 messages</span> })
    expect(screen.getByText('12 messages').parentElement?.querySelector('h2')?.textContent).toBe(
      'Rename set',
    )
  })
})
