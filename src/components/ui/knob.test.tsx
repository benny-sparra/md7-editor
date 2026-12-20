import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Knob } from './knob'

function Harness({ disabled = false, onValue }: { disabled?: boolean; onValue?: () => void }) {
  const [value, setValue] = useState(50)
  return (
    <>
      <label htmlFor="cutoff">Filter cutoff</label>
      <Knob
        id="cutoff"
        min={0}
        max={100}
        value={value}
        disabled={disabled}
        aria-valuetext={`${value} %`}
        onValueChange={(next) => {
          setValue(next)
          onValue?.()
        }}
      />
    </>
  )
}

afterEach(cleanup)

describe('Knob', () => {
  it('is a labelled slider in the tab order', async () => {
    render(<Harness />)
    const knob = screen.getByRole('slider', { name: 'Filter cutoff' })
    expect(knob.getAttribute('aria-valuetext')).toBe('50 %')
    await userEvent.tab()
    expect(document.activeElement).toBe(knob)
  })

  it('takes key-driven changes from the native range input', () => {
    render(<Harness />)
    const knob = screen.getByRole('slider', { name: 'Filter cutoff' })
    fireEvent.change(knob, { target: { value: '51' } })
    expect(knob).toHaveProperty('value', '51')
  })

  it('raises the value when dragged up and lowers it when dragged down', () => {
    render(<Harness />)
    const knob = screen.getByRole('slider', { name: 'Filter cutoff' })
    const face = knob.parentElement!
    fireEvent.pointerDown(face, { button: 0, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(face, { clientY: 60, pointerId: 1 })
    expect(knob).toHaveProperty('value', '75')
    expect(document.activeElement).toBe(knob)
    fireEvent.pointerMove(face, { clientY: 260, pointerId: 1 })
    expect(knob).toHaveProperty('value', '0')
    fireEvent.pointerUp(face, { pointerId: 1 })
    fireEvent.pointerMove(face, { clientY: 0, pointerId: 1 })
    expect(knob).toHaveProperty('value', '0')
  })

  it('ignores drags and leaves the tab order when disabled', async () => {
    const onValue = vi.fn()
    render(<Harness disabled onValue={onValue} />)
    const knob = screen.getByRole('slider', { name: 'Filter cutoff' })
    expect(knob).toHaveProperty('disabled', true)
    fireEvent.pointerDown(knob.parentElement!, { button: 0, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(knob.parentElement!, { clientY: 0, pointerId: 1 })
    expect(onValue).not.toHaveBeenCalled()
    await userEvent.tab()
    expect(document.activeElement).not.toBe(knob)
  })
})
