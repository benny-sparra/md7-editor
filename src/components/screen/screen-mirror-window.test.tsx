import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { ScreenMirrorWindow } from '@/components/screen/screen-mirror-window'
import { fakeDevice } from '@/hooks/test/fake-device'
import type { MonitorActions, MonitorState } from '@/hooks/use-monitor'
import { DeviceProvider } from '@/lib/device/device-provider'
import { initialMd7MonitorState } from '@/lib/midi/md7-state'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

/** No MIDI yet: the guide works without a device. */
const monitor = {
  state: {
    access: 'idle',
    error: null,
    inputs: [],
    selectedId: null,
    autoDetect: true,
    connection: 'no-md7',
    monitor: initialMd7MonitorState,
  } satisfies MonitorState,
  actions: {} as MonitorActions,
}

/** Help is off until it is turned on, so the tests of its notes turn it on first. */
const renderWindow = ({ help = true } = {}) => {
  if (help) localStorage.setItem('md7.screenHelp', 'on')
  return render(
    <DeviceProvider device={fakeDevice()}>
      <ScreenMirrorWindow monitor={monitor} slots={[]} onClose={() => {}} />
    </DeviceProvider>,
  )
}

/** The titles of the notes not hidden: there should only ever be one. */
const shownNote = () =>
  screen
    .getAllByRole('heading', { level: 3, hidden: true })
    .filter((heading) => !heading.closest('.invisible'))
    .map((heading) => heading.textContent?.replace(/^\d+/, ''))
    .join()

describe('ScreenMirrorWindow without an MD-7', () => {
  it('teaches the Synthesizer page without a device, from the keyboard', async () => {
    renderWindow()
    const user = userEvent.setup()
    screen.getByRole('complementary', { name: 'MD-7 Screen' })
    const picture = screen.getByRole('img', { name: 'Example MD-7 screen: Synthesizer' })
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
    expect(text(markers[10]!)).toContain('Not marked on the screen.')
  })

  it('says in its title bar that MIDI isn’t connected', () => {
    renderWindow()
    const title = screen.getByRole('heading', { level: 2, name: 'MD-7 Screen' })
    expect(within(title.parentElement!).getByText('MIDI not connected')).toBeTruthy()
  })

  it('picks a mode from a menu in the device’s order, from the keyboard', async () => {
    renderWindow()
    const user = userEvent.setup()
    const modes = within(screen.getByRole('tablist', { name: 'Modes' })).getAllByRole('tab')
    expect(modes.map((mode) => mode.textContent)).toEqual([
      'Synthesizer',
      'Drum Looper',
      'Beat & Sampler',
      'Sequencer',
      'Turntable',
      'MIDI / USB',
      'Settings',
    ])
    expect(modes.filter((mode) => mode.tabIndex === 0)).toEqual([modes[0]])

    // The arrows only move: choosing takes Enter or Space, as it can switch the MD-7.
    modes[0]!.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(modes[1])
    expect(modes[0]!.getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{Enter}')
    expect(modes[1]!.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Drum Looper' })).toBeTruthy()
    const notes = within(screen.getByRole('toolbar', { name: 'Notes' })).getAllByRole('button')
    expect(notes.map((note) => note.getAttribute('aria-label'))).toEqual([
      '1. Voices',
      '2. Pattern',
      '3. Step',
      '4. Tempo',
      '5. Play or pause',
    ])
    expect(shownNote()).toBe('Voices')

    await user.keyboard('{ArrowDown} ')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Beat & Sampler' })).toBeTruthy()
    expect(shownNote()).toBe('Kit keys')

    await user.keyboard('{ArrowDown} ')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Sequencer' })).toBeTruthy()
    expect(shownNote()).toBe('Play and record')

    await user.keyboard('{ArrowDown} ')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Turntable' })).toBeTruthy()
    expect(shownNote()).toBe('File')

    await user.keyboard('{ArrowDown} ')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: MIDI / USB' })).toBeTruthy()
    expect(shownNote()).toBe('Bluetooth')

    await user.keyboard('{ArrowDown} ')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Settings' })).toBeTruthy()
    expect(shownNote()).toBe('USB audio')

    await user.keyboard('{End}{Enter}')
    expect(screen.getByRole('tabpanel', { name: 'Settings' })).toBeTruthy()
    await user.keyboard('{Home}{Enter}')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Synthesizer' })).toBeTruthy()
  })

  it('picks a mode from the narrow window’s drop-down list, which stays in step with the menu', async () => {
    renderWindow()
    const user = userEvent.setup()
    const list = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Mode' })
    expect(list.value).toBe('free-play')
    await user.selectOptions(list, 'Sequencer')
    expect(screen.getByRole('img', { name: 'Example MD-7 screen: Sequencer' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Sequencer' }).getAttribute('aria-selected')).toBe(
      'true',
    )
    await user.click(screen.getByRole('tab', { name: 'Turntable' }))
    expect(list.value).toBe('turntable')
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

  it('starts without the help, and remembers the choice either way', async () => {
    renderWindow({ help: false })
    const user = userEvent.setup()
    const help = () => screen.getByRole<HTMLInputElement>('switch', { name: 'Show help' })
    expect(help().checked).toBe(false)
    expect(screen.queryByRole('toolbar', { name: 'Notes' })).toBeNull()
    screen.getByRole('img', { name: 'Example MD-7 screen: Synthesizer' })

    help().focus()
    await user.keyboard(' ')
    expect(screen.getByRole('toolbar', { name: 'Notes' })).toBeTruthy()
    cleanup()
    renderWindow({ help: false })
    expect(help().checked).toBe(true)

    await user.click(help())
    cleanup()
    renderWindow({ help: false })
    expect(help().checked).toBe(false)
  })
})
