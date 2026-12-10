import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import type { CardController } from '@/hooks/use-card'
import type { SetController } from '@/hooks/use-set'
import { fakeDevice } from '@/hooks/test/fake-device'
import { useMonitor } from '@/hooks/use-monitor'
import { DeviceProvider } from '@/lib/device/device-provider'
import { MidiAccessError } from '@/lib/midi/midi-access'
import { HeaderMidiStatus } from '@/components/shell/header-midi-status'
import { SettingsMenu } from '@/components/shell/settings-menu'

afterEach(cleanup)

const card = { state: { status: 'closed' } } as unknown as CardController
const set = {} as SetController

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
    expect(within(settings).queryByRole('region', { name: 'MD-7 link' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Connect MIDI' }))
    const link = await within(settings).findByRole('region', { name: 'MD-7 link' })
    expect(within(link).getByRole('alert').textContent).toMatch(/MIDI permission was refused/)

    device.midiError = null
    within(link).getByRole('button', { name: 'Connect MIDI' }).focus()
    await user.keyboard('{Enter}')
    expect(await within(link).findByRole('combobox', { name: 'MIDI input' })).toBeTruthy()
  })
})
