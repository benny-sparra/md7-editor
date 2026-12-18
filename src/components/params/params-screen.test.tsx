import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

/** The app on `route`, with a virtual MD-7 whose firmware has `capabilities`. */
function open(route: 'sound' | 'settings', capabilities = 7) {
  window.history.replaceState(null, '', `/${route}`)
  const device = fakeDevice()
  const unit = giveCard(device.md7, { capabilities })
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  return { device, unit, user: userEvent.setup() }
}

const control = (name: string) =>
  screen.findByLabelText<HTMLInputElement>(name, {}, { timeout: 5000 })
/** The screen's code loads on first use, which can pass the default second when the CPU is busy. */
const shows = (text: RegExp) => screen.findByText(text, {}, { timeout: 5000 })
const enabled = async (name: string) => {
  const found = await control(name)
  await waitFor(() => expect(found).toHaveProperty('disabled', false), { timeout: 5000 })
  return found
}

describe('Sound screen', () => {
  it('moves the filter type with the arrow keys as one group', async () => {
    const { unit, user } = open('sound')
    const lp24 = await screen.findByRole('radio', { name: 'Low pass 24 dB' }, { timeout: 5000 })
    await waitFor(() => expect(lp24).toHaveProperty('checked', true), { timeout: 5000 })
    expect(screen.getByRole('group', { name: 'Filter type' })).toBeTruthy()
    lp24.focus()
    await user.keyboard('{ArrowRight}')
    await waitFor(() => expect(unit.params.get('filterType')).toBe(2))
  })

  it('reads the MD-7, sets from the keyboard and follows its controls', async () => {
    const { unit, user } = open('sound')
    const cutoff = await enabled('Filter cutoff')
    expect(cutoff.value).toBe('127')

    const patch = await enabled('Patch')
    await user.click(patch)
    await user.click(await screen.findByRole('option', { name: /^1:/ }))
    await waitFor(() => expect(unit.params.get('patch')).toBe(1))

    const type = await screen.findByRole('radio', { name: 'High pass' }, { timeout: 5000 })
    await waitFor(() => expect(type).toHaveProperty('disabled', false), { timeout: 5000 })
    await user.click(type)
    await waitFor(() => expect(unit.params.get('filterType')).toBe(3))

    act(() => unit.turn('filterCutoff', 12))
    await waitFor(() => expect(cutoff.value).toBe('12'))
  })

  it('says why the MD-7 kept a value', async () => {
    const { unit, user } = open('sound')
    unit.refusesParam = (name) => name === 'octave'
    const octave = await screen.findByRole('radio', { name: '+2' })
    await waitFor(() => expect(octave.matches(':disabled')).toBe(false), { timeout: 5000 })
    await user.click(octave)
    await shows(/It only changes while Free Play is showing/)
    expect(screen.getByRole('radio', { name: '0' })).toHaveProperty('checked', true)
  })

  it('narrows the patch list by what is typed, and chooses with the keyboard', async () => {
    const { unit, user } = open('sound')
    const patch = await enabled('Patch')
    await user.click(patch)
    const all = (await screen.findAllByRole('option')).length
    await user.keyboard('brass')
    const left = screen.getAllByRole('option')
    expect(left.length).toBeGreaterThan(0)
    expect(left.length).toBeLessThan(all)
    for (const option of left) expect(option.textContent?.toLowerCase()).toContain('brass')
    await user.keyboard('{ArrowDown}{Enter}')
    const picked = left[1].textContent ?? ''
    await waitFor(() => expect(patch.textContent).toContain(picked))
    expect(unit.params.get('patch')).toBe(Number(picked.split(':')[0]))
    await user.click(patch)
    await user.keyboard('zzzz')
    expect(await screen.findByText('No patch matches')).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(patch)
  })

  it('centres the bend with its button, and on leaving', async () => {
    const { unit, user } = open('sound')
    const centre = screen.findByRole('button', { name: 'Centre bend' })
    const bend = await enabled('Pitch bend')
    expect(await centre).toHaveProperty('disabled', true)

    act(() => unit.turn('bend', 40))
    await waitFor(() => expect(bend.value).toBe('40'))
    await user.click(await centre)
    await waitFor(() => expect(unit.params.get('bend')).toBe(0))

    fireEvent.change(bend, { target: { value: '30' } })
    await waitFor(() => expect(unit.params.get('bend')).toBe(30))
    await user.click(screen.getByRole('link', { name: 'Pads' }))
    await waitFor(() => expect(unit.params.get('bend')).toBe(0))
  })

  it('disables everything and says why on firmware without parameters', async () => {
    open('sound', 3)
    await shows(/firmware can’t share these/)
    const cutoff = await control('Filter cutoff')
    expect(cutoff).toHaveProperty('disabled', true)
    const describedBy = cutoff.getAttribute('aria-describedby')!
    expect(document.getElementById(describedBy)?.textContent).toMatch(/firmware update/)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})

describe('Older firmware', () => {
  it('says an update is needed when the MD-7 doesn’t answer at all', async () => {
    window.history.replaceState(null, '', '/sound')
    render(
      <DeviceProvider device={fakeDevice()}>
        <App />
      </DeviceProvider>,
    )
    await screen.findByText(/firmware can’t share these/, {}, { timeout: 8000 })
    expect(screen.queryByRole('alert')).toBeNull()
  }, 15_000)
})

describe('Settings screen', () => {
  it('asks before turning on USB audio, then says where the MD-7 went', async () => {
    const { device, unit, user } = open('settings')
    const audio = await enabled('USB audio')

    await user.click(audio)
    await screen.findByRole('dialog', { name: 'Turn USB audio on?' })
    await user.click(screen.getByRole('button', { name: 'Keep USB audio off' }))
    expect(unit.params.get('usbAudio')).toBe(0)

    await user.click(audio)
    await user.click(screen.getByRole('button', { name: 'Turn on USB audio' }))
    await screen.findByText(/USB audio is on, so the MD-7 has left this computer/)
    expect(unit.params.get('usbAudio')).toBe(1)
    act(() => device.md7.disconnect())
    await screen.findByText(/USB audio is on, so the MD-7 has left this computer/)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the MIDI and volume settings disabled, with the reason, on firmware without them', async () => {
    open('settings')
    await enabled('LED brightness')
    const channel = await control('MIDI channel')
    expect(channel).toHaveProperty('disabled', true)
    const ids = channel.getAttribute('aria-describedby')!.split(' ')
    const description = ids.map((id) => document.getElementById(id)?.textContent).join(' ')
    expect(description).toMatch(/doesn’t have the MIDI and volume settings yet/)
    expect(await control('Speaker volume')).toHaveProperty('disabled', true)
  })

  it('reads and sets the MIDI page and the volumes', async () => {
    const { unit, user } = open('settings', 39)
    const channel = await enabled('MIDI channel')
    expect(channel.value).toBe('1')
    fireEvent.change(channel, { target: { value: '10' } })
    await waitFor(() => expect(unit.params.get('midiChannel')).toBe(10))

    const feel = await enabled('M0 disc feel')
    await user.selectOptions(feel, 'Free spin')
    await waitFor(() => expect(unit.params.get('m0Control')).toBe(2))

    const speaker = await enabled('Speaker volume')
    expect(speaker.value).toBe('80')
    fireEvent.change(speaker, { target: { value: '55' } })
    await waitFor(() => expect(unit.params.get('speakerVolume')).toBe(55))
    act(() => unit.turn('headphoneVolume', 20))
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>('Headphone volume').value).toBe('20'),
    )
  })

  it('keeps Bluetooth off while USB MIDI is on, and asks before USB MIDI goes off', async () => {
    const { device, unit, user } = open('settings', 39)
    unit.turn('usbMidi', 1)
    const usb = await enabled('USB MIDI')
    const bluetooth = await control('Bluetooth MIDI')
    await waitFor(() => expect(bluetooth).toHaveProperty('disabled', true))
    expect(
      bluetooth
        .getAttribute('aria-describedby')!
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' '),
    ).toMatch(/can’t both be on/)

    await user.click(usb)
    await screen.findByRole('dialog', { name: 'Turn USB MIDI off?' })
    await user.click(screen.getByRole('button', { name: 'Keep USB MIDI on' }))
    expect(unit.params.get('usbMidi')).toBe(1)

    await user.click(usb)
    await user.click(screen.getByRole('button', { name: 'Turn off USB MIDI' }))
    await screen.findByText(/USB MIDI is off, so the MD-7 has left this computer/)
    expect(unit.params.get('usbMidi')).toBe(0)
    act(() => device.md7.disconnect())
    await screen.findByText(/USB MIDI is off, so the MD-7 has left this computer/)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says to plug the MD-7 in when it goes', async () => {
    const { device } = open('settings')
    await enabled('LED brightness')
    act(() => device.md7.disconnect())
    await screen.findByText(/Plug the MD-7 in/)
    expect(await control('LED brightness')).toHaveProperty('disabled', true)
    act(() => device.md7.reconnect())
    await enabled('LED brightness')
  })
})
