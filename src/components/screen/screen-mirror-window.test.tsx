import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { ScreenMirrorWindow } from '@/components/screen/screen-mirror-window'

afterEach(cleanup)

const renderWindow = () => render(<ScreenMirrorWindow onClose={() => {}} />)

/** The titles of the notes not hidden: there should only ever be one. */
const shownNote = () =>
  screen
    .getAllByRole('heading', { level: 3, hidden: true })
    .filter((heading) => !heading.closest('.invisible'))
    .map((heading) => heading.textContent?.replace(/^\d+/, ''))
    .join()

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

    // The markers, and the buttons for the notes with nothing to mark, are one tab stop moved
    // with the arrows, Home and End.
    const markers = within(screen.getByRole('toolbar', { name: 'Notes' })).getAllByRole('button')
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
      '10. Octave',
      '11. Keys',
    ])
    expect(markers.filter((m) => m.tabIndex === 0)).toEqual([markers[0]])
    // The first note shows on opening.
    expect(shownNote()).toBe('Disc mode')

    markers[0]!.focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(markers[1])
    expect(shownNote()).toBe('Sound')
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(markers[10])
    expect(shownNote()).toBe('Keys')
    await user.keyboard('{Home}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}')
    expect(document.activeElement).toBe(markers[4])
    expect(shownNote()).toBe('Filter')
    expect(markers[4]!.getAttribute('aria-current')).toBe('true')
    expect(markers[0]!.getAttribute('aria-current')).toBeNull()
    // Each button is described by its note's text, shown or not.
    const text = (marker: HTMLElement) =>
      document.getElementById(marker.getAttribute('aria-describedby')!)?.textContent
    expect(text(markers[4]!)).toContain('Range: 0 to 127.')
    expect(text(markers[4]!)).toContain('Control: M1 (right disc)')
    expect(text(markers[9]!)).toContain('Turn M0, the left disc.')
    expect(text(markers[9]!)).toContain('Not marked on the screen.')
  })

  it('keeps the last note picked by pointer after the pointer leaves', async () => {
    renderWindow()
    const user = userEvent.setup()
    const resonance = screen.getByRole('button', { name: '6. Resonance' })
    await user.hover(resonance)
    expect(shownNote()).toBe('Resonance')
    await user.unhover(resonance)
    expect(shownNote()).toBe('Resonance')
    await user.click(screen.getByRole('button', { name: '10. Octave' }))
    expect(shownNote()).toBe('Octave')
  })
})
