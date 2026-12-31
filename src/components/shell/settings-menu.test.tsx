import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { fakeDevice } from '@/hooks/test/fake-device'
import { useMonitor } from '@/hooks/use-monitor'
import { DeviceProvider } from '@/lib/device/device-provider'
import { MidiAccessError } from '@/lib/midi/midi-access'
import { HeaderMidiStatus } from '@/components/shell/header-midi-status'
import { SettingsMenu } from '@/components/shell/settings-menu'
import { offline } from '@/lib/offline/app-worker'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  localStorage.clear()
})

const card = { state: { status: 'closed' } } as unknown as CardController
const flush = vi.fn(async () => true)
const set = { actions: { flush } } as unknown as SetController

// Kept the same between renders, as the store's own state is.
const READY = { status: 'ready', update: 'none' } as const
const WAITING = { status: 'ready', update: 'waiting' } as const

function Shell() {
  const monitor = useMonitor({ autoConnect: false })
  return (
    <>
      <HeaderMidiStatus monitor={monitor} onShowSettings={() => {}} />
      <SettingsMenu open onOpenChange={() => {}} monitor={monitor} card={card} set={set} />
    </>
  )
}

describe('SettingsMenu MD-7 link', () => {
  it('appears after a refusal, and stays to try again from the keyboard', async () => {
    const device = fakeDevice()
    device.midiError = new MidiAccessError('permission-denied')
    render(
      <DeviceProvider device={device}>
        <Shell />
      </DeviceProvider>,
    )
    const user = userEvent.setup()
    const settings = screen.getByRole('dialog', { name: 'Settings' })
    // Before then it shows only where the header has no room for its own Connect button.
    const link = within(settings).getByRole('region', { name: 'MD-7 link' })
    expect(link.classList).toContain('md:hidden')

    // The header's button comes first.
    await user.click(screen.getAllByRole('button', { name: 'Connect MIDI' })[0]!)
    const alert = await within(link).findByRole('alert')
    expect(alert.textContent).toMatch(/MIDI permission was refused/)
    expect(link.classList).not.toContain('md:hidden')

    device.midiError = null
    within(link).getByRole('button', { name: 'Connect MIDI' }).focus()
    await user.keyboard('{Enter}')
    expect(await within(link).findByRole('combobox', { name: 'MIDI input' })).toBeTruthy()
  })
})

describe('SettingsMenu visits', () => {
  const open = () =>
    render(
      <DeviceProvider device={fakeDevice()}>
        <Shell />
      </DeviceProvider>,
    )

  it('has a switch, worked from the keyboard, that remembers opting out', async () => {
    vi.stubEnv('VITE_CF_BEACON_TOKEN', 'test-token')
    open()
    const visits = () =>
      within(screen.getByRole('region', { name: 'Visits' })).getByRole<HTMLInputElement>('switch', {
        name: 'Count my visits',
      })
    expect(visits().checked).toBe(true)
    visits().focus()
    await userEvent.setup().keyboard(' ')
    expect(visits().checked).toBe(false)

    cleanup()
    open()
    expect(visits().checked).toBe(false)
  })

  it('leaves the switch out of a build that counts nothing', () => {
    vi.stubEnv('VITE_CF_BEACON_TOKEN', '')
    open()
    expect(screen.queryByRole('region', { name: 'Visits' })).toBeNull()
  })
})

describe('SettingsMenu offline use', () => {
  const open = () =>
    render(
      <DeviceProvider device={fakeDevice()}>
        <Shell />
      </DeviceProvider>,
    )
  const region = () => screen.queryByRole('region', { name: 'Offline use' })

  it('says nothing where there is no worker, such as the dev server', () => {
    open()
    expect(region()).toBeNull()
  })

  it('says the editor is ready to open offline', () => {
    vi.spyOn(offline, 'getState').mockReturnValue(READY)
    open()
    expect(region()!.textContent).toContain('The editor opens without a connection.')
    expect(within(region()!).queryByRole('button')).toBeNull()
  })

  it('still offers a new version once its toast is gone', async () => {
    vi.spyOn(offline, 'getState').mockReturnValue(WAITING)
    const load = vi.spyOn(offline, 'load').mockResolvedValue()
    open()
    within(region()!).getByRole('button', { name: 'Load new version' }).focus()
    await userEvent.setup().keyboard('{Enter}')
    expect(flush).toHaveBeenCalled()
    expect(load).toHaveBeenCalled()
  })
})
