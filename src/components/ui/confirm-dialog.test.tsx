import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

afterEach(cleanup)

function renderDialog() {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  render(
    <ConfirmDialog
      open
      title="Clear slot 1?"
      confirmLabel="Clear slot"
      closeLabel="Close"
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      The file stays on the card.
    </ConfirmDialog>,
  )
  return { onConfirm, onCancel }
}

describe('ConfirmDialog', () => {
  it('names the dialog from its title and body, with a decorative alert icon', () => {
    renderDialog()
    const dialog = screen.getByRole('dialog', { name: 'Clear slot 1?' })
    const body = document.getElementById(dialog.getAttribute('aria-describedby') ?? '')
    expect(body?.textContent).toBe('The file stays on the card.')
    expect(body?.previousElementSibling?.getAttribute('aria-hidden')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('focuses the close button first, which cancels', async () => {
    const user = userEvent.setup()
    const { onConfirm, onCancel } = renderDialog()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }))
    await user.keyboard('{Enter}')
    expect(onCancel).toHaveBeenCalledOnce()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('confirms from the keyboard', async () => {
    const user = userEvent.setup()
    const { onConfirm } = renderDialog()
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Clear slot' }))
    await user.keyboard('{Enter}')
    expect(onConfirm).toHaveBeenCalledOnce()
  })
})
