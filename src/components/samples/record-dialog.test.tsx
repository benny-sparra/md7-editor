import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { RecordError } from '@/lib/record/inputs'
import { fakeBrowserInputs } from '@/lib/record/test/fake-browser-inputs'
import type { FakeInputs } from '@/lib/record/test/fake-inputs'
import { WorkspaceError } from '@/lib/workspace/errors'
import { md7Wav } from '@/test/fixtures/wav'
import '@/test/all-screens'

let inputs: FakeInputs

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  inputs = fakeBrowserInputs()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

vi.setConfig({ testTimeout: 15_000 })

/** The Samples screen with the Record dialog open. */
async function openRecord(device: FakeDevice = fakeDevice()) {
  window.history.replaceState(null, '', '/samples')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  const opener = await screen.findByRole('button', { name: 'Record…' }, { timeout: 10_000 })
  expect(inputs.asked).toEqual([])
  await user.click(opener)
  const dialog = within(await screen.findByRole('dialog', { name: 'Record a sample' }))
  return { device, user, dialog, opener }
}

/** The takes in the Library, which the fake device starts with samples of its own in. */
const takes = async ({ library }: FakeDevice) =>
  (await library.list()).filter(({ source }) => /^(Take|Snare) 1\.wav$/.test(source.fileName))

const hear = (seconds: number, level?: number) => act(() => inputs.hear(seconds, level))
const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('RecordDialog', () => {
  it('says what the browser will ask before it asks', async () => {
    inputs.state = 'prompt'
    const { user, dialog } = await openRecord()
    await dialog.findByText(/^Your browser asks before a page can listen/)
    expect(inputs.asked).toEqual([])
    const input = dialog.getByRole('combobox', { name: 'Input' })
    expect(input).toHaveProperty('disabled', true)
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Turn the input on first.',
    )
    const button = dialog.getByRole('button', { name: 'Turn on input' })
    expect(document.activeElement).toBe(button)
    await user.keyboard('{Enter}')
    await dialog.findByRole('button', { name: 'Record' })
    // The one button changes, so focus stays on it.
    expect(document.activeElement).toBe(button)
    expect(input).toHaveProperty('disabled', false)
  })

  it('records a take, saves it to the Library and opens it in the editor', async () => {
    const { device, user, dialog, opener } = await openRecord()
    await dialog.findByRole('button', { name: 'Record' })
    expect(dialog.getAllByRole('meter').map((meter) => meter.getAttribute('aria-label'))).toEqual([
      'Left level',
      'Right level',
    ])
    hear(0.5, 0.5)
    await waitFor(() =>
      expect(dialog.getByRole('meter', { name: 'Left level' }).getAttribute('aria-valuetext')).toBe(
        '-6 dB',
      ),
    )
    const name = dialog.getByRole('textbox', { name: 'Name' })
    expect(name).toHaveProperty('value', 'Take 1')
    await user.clear(name)
    await user.type(name, 'Snare 1')

    await user.click(dialog.getByRole('button', { name: 'Record' }))
    dialog.getByText('Recording. Press Stop when you’re done.')
    expect(leaving()).toBe(true)
    hear(5)
    expect(dialog.getByRole('timer').textContent).toBe('0:05of 5:00')
    await user.click(dialog.getByRole('button', { name: 'Stop' }))

    const editor = await screen.findByRole('dialog', { name: /Snare 1/ }, { timeout: 10_000 })
    expect(screen.queryByRole('dialog', { name: 'Record a sample' })).toBeNull()
    expect(inputs.on).toBe(0)
    expect(leaving()).toBe(false)
    const [sample] = await takes(device)
    expect(sample).toMatchObject({
      name: 'Snare 1',
      role: 'snare',
      source: { fileName: 'Snare 1.wav' },
      md7: { info: { channels: 2, sampleRate: 48_000, frames: 5 * 48_000 } },
    })
    await user.click(within(editor).getByRole('button', { name: 'Close' }))
    expect(opener.isConnected).toBe(true)
    await screen.findByRole('heading', { name: 'Snare 1' })
  })

  it('numbers takes past those in the Library', async () => {
    const device = fakeDevice()
    const wav = md7Wav(100)
    const info = { sampleRate: 48_000, channels: 1, frames: 100 } as never
    await device.library.add({
      name: 'take 1',
      fileName: 'take 1.wav',
      original: wav,
      originalInfo: null,
      md7: wav,
      md7Info: info,
    })
    const { dialog } = await openRecord(device)
    await waitFor(() =>
      expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveProperty('value', 'Take 2'),
    )
  })

  it('warns of clipping, and offers one side of a stereo input', async () => {
    const { user, dialog } = await openRecord()
    await dialog.findByRole('button', { name: 'Record' })
    hear(0.1, 1)
    dialog.getByText('Too loud: the input is clipping. Turn it down at the source.')
    await user.selectOptions(dialog.getByRole('combobox', { name: 'Channels' }), 'Left only')
    expect(dialog.getAllByRole('meter')).toHaveLength(1)
  })

  it('remembers the input chosen, and says why a mono one has no channel choice', async () => {
    inputs.channels = 1
    const { user, dialog, opener } = await openRecord()
    await dialog.findByRole('button', { name: 'Record' })
    const input = dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Input' })
    let allow = () => {}
    inputs.gate = new Promise((resolve) => (allow = resolve))
    await user.selectOptions(input, 'Audio interface')
    // It keeps the focus and the choice while the new input comes on.
    expect(input.disabled).toBe(false)
    expect(input.value).toBe('interface')
    allow()
    await dialog.findByRole('button', { name: 'Record' })
    const channels = dialog.getByRole('combobox', { name: 'Channels' })
    expect(channels).toHaveProperty('disabled', true)
    expect(document.getElementById(channels.getAttribute('aria-describedby')!)?.textContent).toBe(
      'This input has one channel.',
    )
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    expect(inputs.on).toBe(0)
    await user.click(opener)
    await waitFor(() => expect(inputs.asked.at(-1)).toBe('interface'))
    expect(inputs.asked).toEqual([null, 'interface', 'interface'])
  })

  it('says why there’s no input, and tries again', async () => {
    inputs.failWith = new RecordError('no-input')
    const { user, dialog } = await openRecord()
    expect((await dialog.findByRole('alert')).textContent).toMatch(/^No microphone or audio/)
    await user.click(dialog.getByRole('button', { name: 'Try again' }))
    await dialog.findByRole('button', { name: 'Record' })
  })

  it('offers the other inputs when one is unplugged before a take', async () => {
    const { user, dialog } = await openRecord()
    await dialog.findByRole('button', { name: 'Record' })
    act(() => inputs.unplug('default'))
    expect((await dialog.findByRole('alert')).textContent).toMatch(/^The input was disconnected/)
    await user.selectOptions(dialog.getByRole('combobox', { name: 'Input' }), 'Audio interface')
    await dialog.findByRole('button', { name: 'Record' })
  })

  it('says a blocked microphone is blocked without asking for it', async () => {
    inputs.state = 'denied'
    const { dialog } = await openRecord()
    expect((await dialog.findByRole('alert')).textContent).toMatch(/^The microphone is blocked/)
    expect(inputs.asked).toEqual([])
  })

  it('saves what it has when the input is unplugged, and says so over the editor', async () => {
    const { device, user, dialog } = await openRecord()
    await user.click(await dialog.findByRole('button', { name: 'Record' }))
    hear(1)
    act(() => inputs.end())
    const editor = await screen.findByRole('dialog', { name: /Take 1/ }, { timeout: 10_000 })
    within(editor).getByText('The input was disconnected, so Take 1 stops there. It’s saved.')
    expect(await takes(device)).toHaveLength(1)
  })

  it('asks before closing on a take, and lets the microphone go once it’s discarded', async () => {
    const { device, user, dialog, opener } = await openRecord()
    await user.click(await dialog.findByRole('button', { name: 'Record' }))
    hear(1)
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    const ask = within(await screen.findByRole('dialog', { name: 'Discard this take?' }))
    // Still recording behind the question.
    expect(inputs.on).toBe(1)
    await user.click(ask.getByRole('button', { name: 'Keep the take' }))
    dialog.getByRole('button', { name: 'Stop' })

    await user.click(dialog.getByRole('button', { name: 'Close' }))
    await user.click(await screen.findByRole('button', { name: 'Discard take' }))
    expect(screen.queryByRole('dialog', { name: 'Record a sample' })).toBeNull()
    expect(document.activeElement).toBe(opener)
    expect(inputs.on).toBe(0)
    expect(await takes(device)).toEqual([])
  })

  it('comes back, still recording, if the browser closes it anyway', async () => {
    const { user, dialog } = await openRecord()
    await user.click(await dialog.findByRole('button', { name: 'Record' }))
    hear(1)
    const element = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Record a sample' })
    element.removeAttribute('open')
    fireEvent(element, new Event('close'))
    const back = await screen.findByRole<HTMLDialogElement>('dialog', { name: 'Record a sample' })
    expect(back.open).toBe(true)
    within(back).getByRole('button', { name: 'Stop' })
    expect(inputs.on).toBe(1)
  })

  it('keeps a take there was no room for, to save again or download', async () => {
    const { device, user, dialog } = await openRecord()
    const add = vi.spyOn(device.library, 'add').mockRejectedValue(new WorkspaceError('quota'))
    await user.click(await dialog.findByRole('button', { name: 'Record' }))
    hear(1)
    await user.click(dialog.getByRole('button', { name: 'Stop' }))
    expect((await dialog.findByRole('alert')).textContent).toMatch(
      /^The take isn’t in the Library yet\. The browser has run out of storage/,
    )
    expect(leaving()).toBe(true)

    Object.assign(URL, { createObjectURL: () => 'blob:take', revokeObjectURL: () => {} })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await user.click(dialog.getByRole('button', { name: 'Download take' }))
    expect(click).toHaveBeenCalledTimes(1)
    // It's safe on the computer, so nothing asks any more.
    expect(leaving()).toBe(false)

    add.mockRestore()
    await user.click(dialog.getByRole('button', { name: 'Try again' }))
    await screen.findByRole('dialog', { name: /Take 1/ }, { timeout: 10_000 })
    expect(await takes(device)).toHaveLength(1)
  })
})
