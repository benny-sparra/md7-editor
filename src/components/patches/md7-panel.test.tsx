import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'

async function renderPatches() {
  const device = fakeDevice()
  window.history.replaceState(null, '', '/patches')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const panel = within(
    await screen.findByRole('region', { name: 'On your MD-7' }, { timeout: 10_000 }),
  )
  const all = () => device.midi.sent.map((message) => [...message])
  // Without the requests for the MD-7's settings, which have a test of their own.
  const sent = () => all().filter((message) => message[1] !== 119)
  return { device, panel, sent, all }
}

const open = (name: string) =>
  userEvent.setup().click(screen.getByRole('button', { name: `${name}: settings and tags` }))

vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('Md7Panel', () => {
  it('loads the picked patch on the MD-7 and says so', async () => {
    const { panel, sent } = await renderPatches()
    await panel.findByText('Play or open a factory patch to load it on the MD-7.')
    expect(sent()).toEqual([])

    await open('DX7 BRASS 1')
    await panel.findByText('Sent DX7 BRASS 1 to the MD-7.')
    expect(sent()).toEqual([
      [0xb0, 0, 1],
      [0xc0, 0],
    ])
  })

  it('sends nothing for a pick while loading is switched off', async () => {
    const { panel, sent } = await renderPatches()
    await userEvent
      .setup()
      .click(await panel.findByRole('switch', { name: 'Load the patches I pick' }))
    await open('DX7 BRASS 1')
    expect(panel.getByRole('status').textContent).toBe('The MD-7 keeps its own patch.')
    expect(sent()).toEqual([])
  })

  it('sends a sound control, and shows a value only once it is set', async () => {
    const { panel, sent } = await renderPatches()
    const cutoff = await panel.findByRole('slider', { name: 'Cutoff', hidden: true })
    expect(cutoff.getAttribute('aria-valuetext')).toBe('Not set')

    fireEvent.change(cutoff, { target: { value: '30' } })
    expect(cutoff.getAttribute('aria-valuetext')).toBe('30')
    await waitFor(() => expect(sent()).toEqual([[0xb0, 74, 30]]))

    fireEvent.click(panel.getByRole('radio', { name: 'BP', hidden: true }))
    await waitFor(() => expect(sent().at(-1)).toEqual([0xb0, 104, 80]))
  })

  it('uses the channel the MD-7 plays on', async () => {
    const { device, panel, sent } = await renderPatches()
    await panel.findByRole('switch')
    act(() => {
      device.md7.channel = 10
      device.md7.press(60)
    })
    await open('DX7 BRASS 1')
    await waitFor(() => expect(sent().at(-1)).toEqual([0xc9, 0]))
  })

  it('asks the MD-7 for its settings and shows what it reports', async () => {
    const { device, panel, all } = await renderPatches()
    await waitFor(() => expect(all()).toContainEqual([0xb0, 119, 0]))

    act(() => {
      device.md7.emit(0xb0, 0, 1)
      device.md7.emit(0xc0, 0)
      device.md7.emit(0xb0, 74, 90)
      device.md7.emit(0xb0, 104, 80)
    })
    expect(panel.getByRole('status').textContent).toBe('The MD-7 is on DX7 BRASS 1.')
    const cutoff = panel.getByRole('slider', { name: 'Cutoff', hidden: true })
    expect(cutoff.getAttribute('aria-valuetext')).toBe('90')
    expect(panel.getByRole('radio', { name: 'BP', hidden: true })).toHaveProperty('checked', true)
  })

  it('doesn’t take an older MD-7’s velocity mirror for Mod', async () => {
    const { device, panel } = await renderPatches()
    const mod = await panel.findByRole('slider', { name: 'Mod', hidden: true })
    act(() => {
      device.md7.emit(0x90, 60, 100)
      device.md7.emit(0xb0, 1, 100)
    })
    expect(mod.getAttribute('aria-valuetext')).toBe('Not set')
  })

  it('goes away when the MD-7 is unplugged', async () => {
    const { device, panel } = await renderPatches()
    await panel.findByRole('switch')
    act(() => device.md7.disconnect())
    await waitFor(() => expect(screen.queryByRole('region', { name: 'On your MD-7' })).toBeNull())
  })
})
