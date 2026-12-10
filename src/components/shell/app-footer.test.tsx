import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { useMidiRecorder } from '@/hooks/use-midi-recorder'
import { useMonitor } from '@/hooks/use-monitor'
import { DeviceProvider } from '@/lib/device/device-provider'
import { AppFooter } from '@/components/shell/app-footer'
import { ToastRegion } from '@/components/ui/toast'

afterEach(cleanup)

function Footer() {
  const monitor = useMonitor()
  const recorder = useMidiRecorder(monitor.actions.subscribe)
  return (
    <AppFooter
      onOpenLog={() => {}}
      recorder={recorder}
      connected={monitor.state.connection === 'connected'}
      subscribeMidi={monitor.actions.subscribe}
    />
  )
}

function renderFooter(device: FakeDevice = fakeDevice()) {
  render(
    <DeviceProvider device={device}>
      <ToastRegion>
        <Footer />
      </ToastRegion>
    </DeviceProvider>,
  )
  return { device, footer: within(screen.getByRole('contentinfo')) }
}

describe('AppFooter recording', () => {
  it('records a take from the keyboard and saves it as a MIDI file', async () => {
    const { device, footer } = renderFooter()
    const user = userEvent.setup()
    const record = footer.getByRole('button', { name: 'Record MIDI' })
    await waitFor(() => expect(record.hasAttribute('aria-disabled')).toBe(false))

    record.focus()
    await user.keyboard('{Enter}')
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Recording what you play on the MD-7')
    act(() => {
      device.md7.press(60)
      device.md7.release(60)
    })
    expect(footer.getByText('1 note')).toBeTruthy()

    // The footer's button stays focused, now as Stop and save.
    expect(document.activeElement).toBe(footer.getByRole('button', { name: 'Stop and save' }))
    await user.keyboard(' ')
    expect(screen.getByRole('status').textContent).toContain('Saved the take as a MIDI file.')
    expect(device.downloads.map(({ type }) => type)).toEqual(['audio/midi'])
    expect(document.activeElement).toBe(footer.getByRole('button', { name: 'Record MIDI' }))
  })

  it('stops from the recording notice, and warns when nothing was played', async () => {
    const { device, footer } = renderFooter()
    const user = userEvent.setup()
    const record = footer.getByRole('button', { name: 'Record MIDI' })
    await waitFor(() => expect(record.hasAttribute('aria-disabled')).toBe(false))
    await user.click(record)

    await user.click(
      within(screen.getByRole('status')).getByRole('button', { name: 'Stop and save' }),
    )
    expect(screen.getByRole('status').textContent).toContain(
      'No notes were played, so nothing was saved.',
    )
    expect(device.downloads).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('says why it can’t record while the MD-7 isn’t connected', async () => {
    const device = fakeDevice()
    device.md7.disconnect()
    const { footer } = renderFooter(device)
    const record = footer.getByRole('button', { name: 'Record MIDI' })
    expect(record.getAttribute('aria-disabled')).toBe('true')
    expect(
      document.getElementById(record.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Connect the MD-7 to record what you play.')
    await userEvent.setup().click(record)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
