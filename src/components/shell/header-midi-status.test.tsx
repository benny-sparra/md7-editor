import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { useMonitor } from '@/hooks/use-monitor'
import { DeviceProvider } from '@/lib/device/device-provider'
import { MidiAccessError } from '@/lib/midi/midi-access'
import { HeaderMidiStatus } from '@/components/shell/header-midi-status'

afterEach(cleanup)

function Status({ onShowSettings }: { onShowSettings: () => void }) {
  const monitor = useMonitor({ autoConnect: false })
  return <HeaderMidiStatus monitor={monitor} onShowSettings={onShowSettings} />
}

function renderStatus(device: FakeDevice = fakeDevice()) {
  const onShowSettings = vi.fn()
  render(
    <DeviceProvider device={device}>
      <Status onShowSettings={onShowSettings} />
    </DeviceProvider>,
  )
  return { device, onShowSettings, user: userEvent.setup() }
}

const connectButton = () => screen.getByRole('button', { name: 'Connect MIDI' })

describe('HeaderMidiStatus', () => {
  it('connects from the keyboard and moves focus to the state', async () => {
    const { user } = renderStatus()
    expect(connectButton().textContent).toBe('Connect MIDI')
    expect(
      document.getElementById(connectButton().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Your browser will ask to let this site control your MIDI devices.')

    await user.tab()
    expect(document.activeElement).toBe(connectButton())
    await user.keyboard('{Enter}')

    await waitFor(() => expect(screen.getByText('MD-7 connected')).toBeTruthy())
    expect(screen.queryByRole('button')).toBeNull()
    expect(document.activeElement?.textContent).toBe('MD-7 connected')
  })

  it('opens the connection help when the MD-7 isn’t there', async () => {
    const { device, user, onShowSettings } = renderStatus()
    await user.click(connectButton())
    await screen.findByText('MD-7 connected')

    act(() => device.md7.disconnect())
    const help = screen.getByRole('button', { name: 'MD-7 disconnected' })
    expect(document.getElementById(help.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Opens the settings, which say how to connect it.',
    )
    await user.tab()
    expect(document.activeElement).toBe(help)
    await user.keyboard('{Enter}')
    expect(onShowSettings).toHaveBeenCalledOnce()
  })

  it('stays focused and says so while the browser is asking', async () => {
    const device = fakeDevice()
    const requestMidi = vi.fn(() => new Promise<never>(() => {}))
    device.requestMidi = requestMidi
    const { user } = renderStatus(device)

    await user.click(connectButton())
    const waiting = screen.getByRole('button', { name: 'Waiting…' })
    expect(waiting.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(waiting)
    await user.click(waiting)
    expect(requestMidi).toHaveBeenCalledTimes(1)
  })

  it('sends a refusal to the settings', async () => {
    const device = fakeDevice()
    device.midiError = new MidiAccessError('permission-denied')
    const { user, onShowSettings } = renderStatus(device)

    await user.click(connectButton())
    const blocked = await screen.findByRole('button', { name: 'MIDI blocked' })
    await user.click(blocked)
    expect(onShowSettings).toHaveBeenCalledOnce()
  })

  it.each(['unsupported', 'insecure-context'] as const)(
    'offers nothing to press when MIDI is %s',
    async (code) => {
      const device = fakeDevice()
      device.midiError = new MidiAccessError(code)
      const { user } = renderStatus(device)

      await user.click(connectButton())
      expect(await screen.findByText('MIDI unavailable')).toBeTruthy()
      expect(screen.queryByRole('button')).toBeNull()
    },
  )

  it('offers another go after an unexplained failure', async () => {
    const device = fakeDevice()
    device.midiError = new Error('boom')
    const { user } = renderStatus(device)

    await user.click(connectButton())
    await waitFor(() => expect(connectButton().hasAttribute('aria-disabled')).toBe(false))
    device.midiError = null
    await user.click(connectButton())
    expect(await screen.findByText('MD-7 connected')).toBeTruthy()
  })
})
