import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import type { Device } from '@/lib/device/types'
import { ScreenMirrorWindow, type ScreenWindowView } from '@/components/screen/screen-mirror-window'

afterEach(cleanup)

function Window() {
  const [view, setView] = useState<ScreenWindowView>('live')
  return <ScreenMirrorWindow view={view} onViewChange={setView} onClose={() => {}} />
}

function renderWindow(device: Device = fakeDevice()) {
  render(
    <DeviceProvider device={device}>
      <Window />
    </DeviceProvider>,
  )
}

describe('ScreenMirrorWindow', () => {
  it('connects, pauses and disconnects from the keyboard, with help for the page', async () => {
    renderWindow()
    const user = userEvent.setup()
    expect(screen.getByRole('status').textContent).toBe('Not connected')
    expect(screen.getByText('The emulator shows a sample Free Play page.')).toBeTruthy()

    screen.getByRole('button', { name: 'Connect' }).focus()
    await user.keyboard('{Enter}')
    const picture = await screen.findByRole('img', { name: 'MD-7 screen: Free Play' })
    expect(picture.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(picture.getAttribute('aria-describedby')!)?.textContent).toMatch(
      /^Text on screen: FREE PLAY, Demo Patch/,
    )
    expect(screen.getByRole('status').textContent).toBe('Live')
    const help = screen.getByRole('region', { name: 'Free Play' })
    expect(within(help).getByText('Open or close the sound browser.')).toBeTruthy()
    // Fn has no Free Play entry of its own, so it shows the general one.
    expect(within(help).getByText('Hold for the mode menu.')).toBeTruthy()
    // While connected, the device's controls can be pressed from here.
    expect(screen.getByRole('region', { name: 'Remote control' })).toBeTruthy()

    const pause = screen.getByRole('button', { name: 'Pause' })
    pause.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('status').textContent).toBe('Paused')
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy()

    screen.getByRole('button', { name: 'Disconnect' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Not connected'))
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.queryByRole('region', { name: 'Remote control' })).toBeNull()
  })

  it('teaches the Free Play page without a device, from the keyboard', async () => {
    renderWindow({ ...fakeDevice(), kind: 'real' })
    const user = userEvent.setup()
    screen.getByRole('tab', { name: 'Live screen' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Learn the MD-7' }))
    expect(screen.getByRole('img', { name: 'Sample MD-7 screen: Free Play' })).toBeTruthy()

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
    await user.tab()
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
    await user.click(screen.getByRole('tab', { name: 'Learn the MD-7' }))
    await user.hover(screen.getByText('Turn M0, the left disc.'))
    expect(screen.getByRole('button', { name: 'Octave' }).getAttribute('aria-current')).toBe('true')
    await user.hover(screen.getByRole('button', { name: '6. Resonance' }))
    expect(screen.getByRole('button', { name: 'Resonance' }).getAttribute('aria-current')).toBe(
      'true',
    )
  })

  it('puts the notes on the live Free Play screen when asked', async () => {
    renderWindow()
    const user = userEvent.setup()
    expect(screen.queryByRole('button', { name: 'Show notes' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Connect' }))
    const toggle = await screen.findByRole('button', { name: 'Show notes' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('toolbar', { name: 'Notes on the screen' })).toBeNull()

    toggle.focus()
    await user.keyboard('{Enter}')
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('toolbar', { name: 'Notes on the screen' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'MD-7 screen: Free Play' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Not connected'))
    expect(screen.queryByRole('toolbar', { name: 'Notes on the screen' })).toBeNull()
  })

  it('says why Connect is unavailable without Web Serial', () => {
    renderWindow({ ...fakeDevice(), kind: 'real' })
    const connect = screen.getByRole('button', { name: 'Connect' }) as HTMLButtonElement
    expect(connect.disabled).toBe(true)
    expect(connect.getAttribute('aria-describedby')).toBeTruthy()
    expect(document.getElementById(connect.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Connecting needs Web Serial, which only Chrome and Edge on a computer have.',
    )
    expect(screen.getByText(/Power In port/)).toBeTruthy()
  })
})
