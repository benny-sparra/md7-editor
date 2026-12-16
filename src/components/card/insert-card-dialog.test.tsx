import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { InsertCardDialog } from './insert-card-dialog'

afterEach(cleanup)

function renderDialog() {
  const onChoose = vi.fn()
  const onUsb = vi.fn()
  render(<InsertCardDialog onChoose={onChoose} onUsb={onUsb} onClose={vi.fn()} />)
  return { onChoose, onUsb }
}

describe('InsertCardDialog', () => {
  it('starts on the folder choice, so Enter goes to the picker as before', async () => {
    const { onChoose, onUsb } = renderDialog()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose card…' }))
    await userEvent.setup().keyboard('{Enter}')
    expect(onChoose).toHaveBeenCalledOnce()
    expect(onUsb).not.toHaveBeenCalled()
  })

  it('offers the USB cable as a button the keyboard reaches', async () => {
    const { onChoose, onUsb } = renderDialog()
    const usb = screen.getByRole('button', { name: 'Send over USB' })
    usb.focus()
    await userEvent.setup().keyboard('{Enter}')
    expect(onUsb).toHaveBeenCalledOnce()
    expect(onChoose).not.toHaveBeenCalled()
    expect(screen.getByText(/USB MIDI switched on/)).toBeTruthy()
  })
})
