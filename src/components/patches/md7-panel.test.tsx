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
  const sent = () => device.midi.sent.map((message) => [...message])
  return { device, panel, sent }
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

  it('asks for the MD-7 when it is unplugged', async () => {
    const { device, panel } = await renderPatches()
    await panel.findByRole('switch')
    act(() => device.md7.disconnect())
    await panel.findByText(/^Connect your MD-7/)
    expect(panel.queryByRole('slider', { hidden: true })).toBeNull()
  })
})
