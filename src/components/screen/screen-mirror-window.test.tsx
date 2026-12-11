import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { ScreenMirrorWindow } from '@/components/screen/screen-mirror-window'

afterEach(cleanup)

const renderWindow = () => render(<ScreenMirrorWindow onClose={() => {}} />)

describe('ScreenMirrorWindow', () => {
  it('teaches the Free Play page without a device, from the keyboard', async () => {
    renderWindow()
    const user = userEvent.setup()
    screen.getByRole('complementary', { name: 'Learn the MD-7' })
    expect(screen.queryByRole('tablist')).toBeNull()
    const picture = screen.getByRole('img', { name: 'Sample MD-7 screen: Free Play' })
    expect(document.getElementById(picture.getAttribute('aria-describedby')!)?.textContent).toMatch(
      /^Text on screen: FREE PLAY, Demo Patch/,
    )

    // The markers are one tab stop, moved with the arrows, Home and End.
    const markers = within(screen.getByRole('toolbar', { name: 'Notes on the screen' }))
      .getAllByRole('button')
      .map((button) => button as HTMLButtonElement)
    expect(markers.map((m) => m.getAttribute('aria-label'))).toEqual([
      '1. Disc mode',
      '2. Sound',
      '3. Bend',
      '4. Modulation',
      '5. Filter',
      '6. Resonance',
      '7. Filter envelope',
      '8. Key tracking',
      '9. Volume',
    ])
    expect(markers.filter((m) => m.tabIndex === 0)).toEqual([markers[0]])
    markers[0]!.focus()
    expect(document.activeElement).toBe(markers[0])
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(markers[1])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(markers[8])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(markers[0])

    // The list is one tab stop too, and each note's title is described by its text.
    const list = within(screen.getByRole('list', { name: 'Free Play notes' }))
    const titles = list.getAllByRole('button')
    expect(titles).toHaveLength(11)
    await user.tab()
    expect(document.activeElement).toBe(titles[0])
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}')
    const filter = list.getByRole('button', { name: 'Filter' })
    expect(document.activeElement).toBe(filter)
    const text = document.getElementById(filter.getAttribute('aria-describedby')!)?.textContent
    expect(text).toContain('Range: 0 to 127.')
    expect(text).toContain('Control: M1 (right disc)')
    // Focusing a note marks its place on the screen.
    expect(filter.getAttribute('aria-current')).toBe('true')
    expect(markers[4]!.getAttribute('aria-current')).toBe('true')
    expect(markers[0]!.getAttribute('aria-current')).toBeNull()

    await user.keyboard('{End}')
    expect(document.activeElement).toBe(list.getByRole('button', { name: 'Keys' }))
    expect(list.getAllByText('Not marked on the screen.')).toHaveLength(2)
  })

  it('marks a note when the pointer is on it', async () => {
    renderWindow()
    const user = userEvent.setup()
    await user.hover(screen.getByText('Turn M0, the left disc.'))
    expect(screen.getByRole('button', { name: 'Octave' }).getAttribute('aria-current')).toBe('true')
    await user.hover(screen.getByRole('button', { name: '6. Resonance' }))
    expect(screen.getByRole('button', { name: 'Resonance' }).getAttribute('aria-current')).toBe(
      'true',
    )
  })
})
