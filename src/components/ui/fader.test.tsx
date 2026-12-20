import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { Fader } from './fader'

function Cutoff({ start }: { start: number }) {
  const [value, setValue] = useState(start)
  return <Fader aria-label="Cutoff" min={0} max={127} value={value} onValueChange={setValue} />
}

afterEach(cleanup)

describe('Fader', () => {
  it('is a named native slider that takes focus when dragged', () => {
    render(<Cutoff start={0} />)
    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Cutoff' })
    const fader = slider.parentElement!
    fireEvent.pointerDown(fader, { button: 0, pointerId: 1, clientY: 100 })
    expect(document.activeElement).toBe(slider)
    // The cap keeps under the pointer: its 82 px of travel is the whole range.
    fireEvent.pointerMove(fader, { pointerId: 1, clientY: 59 })
    expect(slider.value).toBe('64')
    fireEvent.pointerMove(fader, { pointerId: 1, clientY: -500 })
    expect(slider.value).toBe('127')
    fireEvent.pointerUp(fader, { pointerId: 1 })
    fireEvent.pointerMove(fader, { pointerId: 1, clientY: 100 })
    expect(slider.value).toBe('127')
  })

  it('moves a tenth as far with Shift held', () => {
    render(<Cutoff start={60} />)
    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Cutoff' })
    const fader = slider.parentElement!
    fireEvent.pointerDown(fader, { button: 0, pointerId: 1, clientY: 100 })
    fireEvent.pointerMove(fader, { pointerId: 1, clientY: 59, shiftKey: true })
    expect(slider.value).toBe('66')
  })
})
