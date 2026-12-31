import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { useMonitor } from '@/hooks/use-monitor'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { encodeErrorReply } from '@/lib/sysex/protocol'
import { FirmwareToast } from './firmware-toast'

function Connected() {
  return <FirmwareToast monitor={useMonitor().state} />
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

/** Rendered, with MIDI connected: React holds updates back until `act` ends, so on its own. */
async function show(device: FakeDevice) {
  render(
    <DeviceProvider device={device}>
      <Connected />
    </DeviceProvider>,
  )
  await wait(0)
}

const message = () => screen.queryByText(/firmware is too old.*needs version 1\.0\.1 or later/)
/** Longer than every attempt takes, answered or not. */
const LONG_ENOUGH = 60_000

/** Every feature of released firmware, without the edited patches that aren't released yet. */
const RELEASED = 0b0111111

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('FirmwareToast', () => {
  it('says nothing about released firmware', async () => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { capabilities: RELEASED })
    await show(device)
    await wait(LONG_ENOUGH)
    expect(unit.requests.map(({ command }) => command)).toEqual(['hello'])
    expect(message()).toBeNull()
  })

  it.each([
    ['has no parameter pages 2 and 3', 0b0011111],
    ['only reads and writes the card', 0b0000011],
  ])('links to the updater when the firmware %s', async (_, capabilities) => {
    const device = fakeDevice()
    giveCard(device.md7, { capabilities })
    await show(device)
    await wait(LONG_ENOUGH)
    expect(message()?.closest('[role="status"]')).toBeTruthy()
    const link = screen.getByRole('link', { name: /^Update the MD-7/ })
    expect(link.getAttribute('href')).toBe('https://machdevices.com/pages/firmware-update')
  })

  it('links to the updater when the firmware is too old to answer', async () => {
    await show(fakeDevice())
    await wait(LONG_ENOUGH)
    expect(message()).toBeTruthy()
  })

  it('gives an MD-7 that is still starting up time to answer in full', async () => {
    const device = fakeDevice()
    await show(device)
    await wait(5000)
    giveCard(device.md7, { capabilities: 3 })
    await wait(4000)
    giveCard(device.md7, { capabilities: RELEASED })
    await wait(LONG_ENOUGH)
    expect(message()).toBeNull()
  })

  it('doesn’t blame firmware that speaks another protocol', async () => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { capabilities: 3 })
    unit.answer = ({ seq }) => encodeErrorReply(seq, 0x01, 'bad-version')
    await show(device)
    await wait(LONG_ENOUGH)
    expect(unit.requests).toHaveLength(1)
    expect(message()).toBeNull()
  })

  it('goes when the MD-7 is unplugged, and stays away once dismissed', async () => {
    const device = fakeDevice()
    giveCard(device.md7, { capabilities: 3 })
    await show(device)
    await wait(LONG_ENOUGH)
    act(() => device.md7.disconnect())
    expect(message()).toBeNull()
    act(() => device.md7.reconnect())
    await wait(LONG_ENOUGH)
    expect(message()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    act(() => device.md7.disconnect())
    act(() => device.md7.reconnect())
    await wait(LONG_ENOUGH)
    expect(message()).toBeNull()
  })
})
