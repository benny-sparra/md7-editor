import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { controlTime, giveUpOnMd7 } from '@/test/skip-time'
import '@/test/all-screens'

/** The Synth screen, with an MD-7 from before SysEx unless `sysEx` gives it the sound pages. */
async function renderPatches({ sysEx = false } = {}) {
  if (!sysEx) controlTime()
  const device = fakeDevice()
  const unit = sysEx ? giveCard(device.md7, { capabilities: 7 }) : null
  window.history.replaceState(null, '', '/patches')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  await screen.findByRole('tab', { name: /^Juno-106/ }, { timeout: 10_000 })
  const all = () => device.midi.sent.map((message) => [...message])
  // Without the requests for the MD-7's settings, which have a test of their own, SysEx, and Synth
  // loading its patch.
  const sent = () =>
    all().filter(
      ([status, first]) =>
        first !== 119 && status !== 0xf0 && status !== 0xc0 && !(status === 0xb0 && first === 0),
    )
  return { device, unit, sent, all }
}

const button = () => screen.getByRole('button', { name: 'Sound design' })
const findWindow = () =>
  screen.findByRole('complementary', { name: 'Sound design' }, { timeout: 10_000 })

/** Opens the Sound design window from its button, and returns it. */
async function design() {
  await userEvent.setup().click(button())
  return within(await findWindow())
}

/** The same, once an MD-7 from before SysEx has been given up on. */
async function plainDesign(device: FakeDevice) {
  const panel = await design()
  await giveUpOnMd7(device)
  return panel
}

vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('SoundDesignWindow', () => {
  it('opens from its button by keyboard, stays over every screen and closes with Escape', async () => {
    await renderPatches({ sysEx: true })
    const user = userEvent.setup()
    expect(button().getAttribute('aria-pressed')).toBe('false')
    button().focus()
    await user.keyboard('{Enter}')
    const opened = await findWindow()
    await waitFor(() => expect(opened.contains(document.activeElement)).toBe(true))
    expect(button().getAttribute('aria-pressed')).toBe('true')

    await user.click(screen.getByRole('link', { name: 'Pads' }))
    expect(window.location.pathname).toBe('/kit')
    expect(screen.getByRole('complementary', { name: 'Sound design' })).toBe(opened)

    within(opened).getByRole('button', { name: 'Close Sound design' }).focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('complementary', { name: 'Sound design' })).toBeNull()
    expect(document.activeElement).toBe(button())
  })

  it('moves with the arrow keys from its Move button', async () => {
    await renderPatches({ sysEx: true })
    const user = userEvent.setup()
    await user.click(button())
    const opened = await findWindow()
    const move = within(opened).getByRole('button', { name: 'Move the Sound design window' })
    expect(document.getElementById(move.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Drag, or use the arrow keys, to move this window.',
    )
    vi.spyOn(opened, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, 300, 200))
    move.focus()
    await user.keyboard('{ArrowRight}')
    expect([opened.style.left, opened.style.top]).toEqual(['124px', '200px'])
    await user.keyboard('{ArrowUp}')
    expect([opened.style.left, opened.style.top]).toEqual(['100px', '176px'])
  })

  it('leaves the MD-7 on its patch when one is picked in the list', async () => {
    const { unit, sent } = await renderPatches({ sysEx: true })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'DX7 BRASS 1' }))
    const sound = await design()
    const cutoff = sound.getByLabelText<HTMLInputElement>('Filter cutoff')
    await waitFor(() => expect(cutoff.disabled).toBe(false), { timeout: 10_000 })
    expect(unit!.params.get('patch')).toBe(0)
    expect(sent()).toEqual([])
    // Nor is there a second place to pick one.
    expect(sound.queryByLabelText('Patch')).toBeNull()
  })

  it('centres a bend made here when the window is closed, not when the screen changes', async () => {
    const { unit } = await renderPatches({ sysEx: true })
    const sound = await design()
    const bend = sound.getByLabelText<HTMLInputElement>('Pitch bend')
    await waitFor(() => expect(bend.disabled).toBe(false), { timeout: 10_000 })
    fireEvent.change(bend, { target: { value: '30' } })
    await waitFor(() => expect(unit!.params.get('bend')).toBe(30))
    const user = userEvent.setup()
    await user.click(screen.getByRole('link', { name: 'Pads' }))
    expect(unit!.params.get('bend')).toBe(30)
    await user.click(sound.getByRole('button', { name: 'Close Sound design' }))
    await waitFor(() => expect(unit!.params.get('bend')).toBe(0))
  })

  it('sends a sound control, and shows a value only once it is set', async () => {
    const { device, sent } = await renderPatches()
    const panel = await plainDesign(device)
    const cutoff = panel.getByRole('slider', { name: 'Cutoff' })
    expect(cutoff.getAttribute('aria-valuetext')).toBe('Not set')

    fireEvent.change(cutoff, { target: { value: '30' } })
    expect(cutoff.getAttribute('aria-valuetext')).toBe('30')
    await waitFor(() => expect(sent()).toEqual([[0xb0, 74, 30]]))

    fireEvent.click(panel.getByRole('radio', { name: 'BP' }))
    await waitFor(() => expect(sent().at(-1)).toEqual([0xb0, 104, 80]))
  })

  it('draws what it doesn’t know in grey, and says what the MD-7 needs until it answers', async () => {
    const { device } = await renderPatches()
    const panel = await plainDesign(device)
    const cutoff = panel.getByRole('slider', { name: 'Cutoff' })
    const opened = await findWindow()
    const graph = () =>
      opened.querySelector('[data-filter-graph]')?.getAttribute('data-filter-graph')
    const grey = () => cutoff.parentElement!.querySelector('[data-unknown]') !== null
    // The line under the controls; the note behind the icon says it too, with more.
    const hint = () =>
      panel.queryByText(
        'The MD-7 needs to be in Synthesizer mode (Free Play before firmware 1.0.5), with firmware that accepts MIDI.',
      )
    expect([graph(), grey()]).toEqual(['unknown', true])
    expect(hint()).toBeTruthy()

    act(() => device.md7.emit(0xb0, 74, 90))
    expect([graph(), grey()]).toEqual(['unknown', false])
    expect(hint()).toBeNull()
    expect(panel.getByRole('button', { name: 'More information' })).toBeTruthy()

    act(() => {
      device.md7.emit(0xb0, 104, 80)
      device.md7.emit(0xb0, 71, 20)
    })
    expect(graph()).toBe('known')
  })

  it('goes to the first and last filter type with Home and End', async () => {
    const { device, sent } = await renderPatches()
    const panel = await plainDesign(device)
    const user = userEvent.setup()
    const last = panel.getByRole('radio', { name: 'HP' })
    panel.getByRole('radio', { name: 'LP12' }).focus()
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(last)
    await waitFor(() => expect(sent().at(-1)).toEqual([0xb0, 104, 112]))
    await user.keyboard('{Home}')
    await waitFor(() => expect(sent().at(-1)).toEqual([0xb0, 104, 16]))
  })

  it('leaves the window open when Escape closes a note in it', async () => {
    await renderPatches()
    const panel = await design()
    const opened = await findWindow()
    const user = userEvent.setup()
    panel.getByRole('button', { name: 'Close Sound design' }).focus()
    // jsdom has no popovers.
    const open = vi.spyOn(opened, 'querySelector').mockReturnValue(document.createElement('div'))
    await user.keyboard('{Escape}')
    expect(opened.isConnected).toBe(true)
    open.mockRestore()
    await user.keyboard('{Escape}')
    expect(opened.isConnected).toBe(false)
  })

  it('uses the channel the MD-7 plays on', async () => {
    const { device, sent } = await renderPatches()
    const panel = await plainDesign(device)
    const cutoff = panel.getByRole('slider', { name: 'Cutoff' })
    act(() => {
      device.md7.channel = 10
      device.md7.press(60)
    })
    fireEvent.change(cutoff, { target: { value: '30' } })
    await waitFor(() => expect(sent().at(-1)).toEqual([0xb9, 74, 30]))
  })

  it('asks the MD-7 for its settings and shows what it reports', async () => {
    const { device, all } = await renderPatches()
    const panel = await plainDesign(device)
    const cutoff = panel.getByRole('slider', { name: 'Cutoff' })
    await waitFor(() => expect(all()).toContainEqual([0xb0, 119, 0]))

    act(() => {
      device.md7.emit(0xb0, 74, 90)
      device.md7.emit(0xb0, 104, 80)
    })
    expect(cutoff.getAttribute('aria-valuetext')).toBe('90')
    expect(panel.getByRole('radio', { name: 'BP' })).toHaveProperty('checked', true)
  })

  it('doesn’t take an older MD-7’s velocity mirror for Mod', async () => {
    const { device } = await renderPatches()
    const panel = await plainDesign(device)
    const mod = panel.getByRole('slider', { name: 'Mod' })
    act(() => {
      device.md7.emit(0x90, 60, 100)
      device.md7.emit(0xb0, 1, 100)
    })
    expect(mod.getAttribute('aria-valuetext')).toBe('Not set')
  })
})
