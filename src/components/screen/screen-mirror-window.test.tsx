import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import type { Device } from '@/lib/device/types'
import { ScreenMirrorWindow } from '@/components/screen/screen-mirror-window'

afterEach(cleanup)

function renderWindow(device: Device = fakeDevice()) {
  render(
    <DeviceProvider device={device}>
      <ScreenMirrorWindow onClose={() => {}} />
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
