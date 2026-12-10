import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import '@/i18n'
import enGB from '@/i18n/locales/en-GB'
import type { DeviceData } from '@/lib/device/modes'
import { ModeSignpost } from './mode-signpost'

afterEach(cleanup)

describe('ModeSignpost', () => {
  it('names the modes as the MD-7 does', () => {
    expect(Object.values(enGB.deviceModes.name)).toEqual([
      'Free Play',
      'Drum Looper',
      'Beat & Sampler',
      'Sequencer',
      'Turntable',
      'MIDI / USB',
    ])
  })

  it.each<[DeviceData, string]>([
    [
      'set',
      'On the MD-7, a set’s samples and kit are used in Free Play, Drum Looper, Beat & Sampler and Sequencer.',
    ],
    ['kit', 'On the MD-7, this kit is played in Beat & Sampler.'],
    ['factoryPatches', 'On the MD-7, factory patches are played in Free Play and Sequencer.'],
  ])('says where %s is used, as plain text', (data, text) => {
    render(<ModeSignpost data={data} />)
    expect(screen.getByText(text).tagName).toBe('P')
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('puts where the slots are used behind an info button that opens on keyboard focus', async () => {
    // jsdom has no popover API; Escape and the popover itself are the browser's.
    const toggle = vi.fn()
    HTMLElement.prototype.togglePopover = toggle
    const user = userEvent.setup()
    render(<ModeSignpost data="slots" />)
    const button = screen.getByRole('button', {
      name: 'Where sample slots are used',
      description:
        'On the MD-7, sample slots are used in Free Play, Drum Looper, Beat & Sampler and Sequencer.',
    })
    const note = screen.getByRole('note', { hidden: true })
    expect(note.getAttribute('popover')).toBe('auto')
    expect(button.getAttribute('popovertarget')).toBe(note.id)

    await user.tab()
    expect(document.activeElement).toBe(button)
    expect(toggle).toHaveBeenLastCalledWith({ force: true, source: button })
    await user.keyboard('{Enter}')
    expect(toggle).toHaveBeenLastCalledWith({ force: true, source: button })
    await user.tab()
    expect(toggle).toHaveBeenLastCalledWith({ force: false })
    Reflect.deleteProperty(HTMLElement.prototype, 'togglePopover')
  })
})
