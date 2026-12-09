import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ScreenPage } from '@/lib/screen/page'
import { ScreenControls } from '@/components/screen/screen-controls'

afterEach(cleanup)

function renderControls(page: ScreenPage = 'sequencer') {
  const press = vi.fn<(command: string) => void>()
  const view = render(<ScreenControls page={page} press={press} />)
  return { press, view, sent: () => press.mock.calls.map(([command]) => command) }
}

describe('ScreenControls', () => {
  it('switches mode from one tab stop moved with the arrow keys', async () => {
    const { sent } = renderControls('sequencer')
    const user = userEvent.setup()
    const modes = screen.getByRole('toolbar', { name: 'Mode' })
    const buttons = within(modes).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Free Play',
      'Drum Looper',
      'Beat & Sampler',
      'Sequencer',
      'Turntable',
      'MIDI / USB',
    ])
    expect(
      within(modes).getByRole('button', { name: 'Sequencer' }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1)

    buttons[0]!.focus()
    await user.keyboard('{ArrowRight}{ArrowRight}{Enter}')
    expect(sent()).toEqual(['bm'])
  })

  it('presses the AUX buttons the page has, and says why the others are unavailable', async () => {
    const { sent } = renderControls('free-play')
    const user = userEvent.setup()
    const aux1 = screen.getByRole('button', { name: 'AUX1' })
    expect(aux1.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(aux1.getAttribute('aria-describedby')!)?.textContent).toBe(
      'The browser can’t press this button on this page.',
    )
    await user.click(aux1)
    expect(sent()).toEqual([])

    screen.getByRole('button', { name: 'AUX2' }).focus()
    await user.keyboard('{Enter}')
    expect(sent()).toEqual(['fxs'])
  })

  it('holds Fn while Space is down, then lets go', async () => {
    const { sent } = renderControls()
    const user = userEvent.setup()
    const fn = screen.getByRole('button', { name: 'Fn' })
    expect(document.getElementById(fn.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Hold for the mode menu.',
    )
    fn.focus()
    await user.keyboard('[Space>]')
    expect(fn.getAttribute('aria-pressed')).toBe('true')
    expect(sent()).toEqual(['nf0'])
    await user.keyboard('[/Space]')
    expect(fn.getAttribute('aria-pressed')).toBe('false')
    expect(sent()).toEqual(['nf0', 'nf1'])
  })

  it('holds keys from the keyboard and the pointer, moving between them with the arrows', async () => {
    const { sent } = renderControls()
    const user = userEvent.setup()
    const keys = screen.getByRole('toolbar', { name: 'MD-7 keys' })
    const c = within(keys).getByRole('button', { name: 'Key C4' })
    c.focus()
    await user.keyboard('{ArrowRight}')
    const cSharp = within(keys).getByRole('button', { name: 'Key C♯4' })
    expect(document.activeElement).toBe(cSharp)
    await user.keyboard('[Enter>]')
    expect(cSharp.getAttribute('aria-pressed')).toBe('true')
    await user.keyboard('[/Enter]')
    expect(sent()).toEqual(['kh61', 'kx61'])

    fireEvent.pointerDown(c)
    fireEvent.pointerUp(c)
    expect(sent().slice(2)).toEqual(['kh60', 'kx60'])
  })

  it('lets go of a held key and Fn when it closes', async () => {
    const { sent, view } = renderControls()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Key E4' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Fn' }))
    view.unmount()
    expect(sent()).toEqual(['kh64', 'nf0', 'kx64', 'nf1'])
  })
})
