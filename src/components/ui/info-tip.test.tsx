import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { InfoTip } from './info-tip'

describe('InfoTip', () => {
  it('links an info button to a popover note', () => {
    render(<InfoTip label="About this">Read me once</InfoTip>)
    const button = screen.getByRole('button', { name: 'About this' })
    const note = screen.getByText('Read me once')
    expect(note.getAttribute('popover')).toBe('auto')
    expect(button.getAttribute('popovertarget')).toBe(note.id)
  })
})
