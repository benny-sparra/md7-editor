import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { readWavInfo } from '@/lib/wav/read'
import { typicalCard } from '@/test/fixtures/cards'
import { md7Wav } from '@/test/fixtures/wav'
import { openSlot } from '@/test/open-slot'
import '@/test/all-screens'

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

async function renderSamples(device = fakeDevice({ seedSet: true })) {
  window.history.replaceState(null, '', '/samples')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  return { device, user: userEvent.setup() }
}

const withCard = () => fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })

describe('SamplesScreen', () => {
  it('lists the set’s slots first, saying which MD-7 modes use them', async () => {
    const { user } = await renderSamples(withCard())
    const crate = await screen.findByRole('tab', { name: /^In this set/ }, { timeout: 10_000 })
    expect(crate.getAttribute('aria-selected')).toBe('true')
    await screen.findByRole('radio', { name: /, slot 258$/ })
    const signpost = { name: 'Where sample slots are used' }
    expect(screen.getByRole('button', signpost)).toBeTruthy()
    // The crates are one tab stop, moved with the arrow keys.
    crate.focus()
    await user.keyboard('{ArrowRight}')
    const library = screen.getByRole('tab', { name: /^Library/ })
    expect(document.activeElement).toBe(library)
    expect(library.getAttribute('aria-selected')).toBe('true')
    screen.getByRole('tabpanel', { name: /^Library/ })
  })

  it('steps through the list from the chosen sample, and opens a slot’s editor', async () => {
    const { user } = await renderSamples(withCard())
    const first = await screen.findByRole('radio', { name: /, slot 258$/ }, { timeout: 10_000 })
    expect((first as HTMLInputElement).checked).toBe(true)
    const heading = screen.getByRole('heading', { level: 2, name: 'KICK' })
    await user.click(screen.getByRole('button', { name: 'Next sample' }))
    expect((screen.getByRole('radio', { name: /, slot 259$/ }) as HTMLInputElement).checked).toBe(
      true,
    )
    expect(heading.textContent).not.toBe('KICK')
    await user.click(screen.getByRole('button', { name: 'Previous sample' }))
    expect(heading.textContent).toBe('KICK')
    // The facts over the name say where it sits.
    screen.getByText(/^Slot 258 · On C4/)

    await openSlot(user, 258)
    screen.getByRole('slider', { name: 'Trim start' })
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('slider', { name: 'Trim start' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit KICK' }))
  })

  it('puts a Library sample no set uses in a free slot from the strip under it', async () => {
    const device = withCard()
    // Seed the Set and the Library before the screen lists the Library.
    await device.openCard()
    const bytes = md7Wav(4800)
    const header = readWavInfo(bytes, bytes.length)
    if (header.status !== 'ok') throw new Error('bad fixture')
    await device.library.add({
      name: 'Clap',
      fileName: 'Clap.wav',
      original: bytes,
      originalInfo: header.info,
      md7: bytes,
      md7Info: header.info,
    })
    const { user } = await renderSamples(device)
    // The card's nine samples and the clap, once the Library has them all.
    await screen.findByRole('tab', { name: /^Library\s*10$/ }, { timeout: 10_000 })
    await user.click(screen.getByRole('tab', { name: /^Not in a set/ }))
    await user.click(await screen.findByRole('radio', { name: 'Clap' }))
    // With no slot, its editor is the audio editor alone.
    await user.click(screen.getByRole('button', { name: 'Edit audio of Clap…' }))
    const editor = screen.getByRole('dialog', { name: 'Clap' })
    await within(editor).findByRole('group', { name: 'Edit audio' })
    expect(within(editor).queryByRole('tab')).toBeNull()
    await user.click(within(editor).getByRole('button', { name: 'Close' }))
    const slot = screen.getByRole('combobox', { name: 'Slot for Clap' }) as HTMLSelectElement
    const free = slot.value
    await user.click(screen.getByRole('button', { name: 'Add to slot' }))
    await user.click(screen.getByRole('tab', { name: /^In this set/ }))
    expect(await screen.findByRole('radio', { name: new RegExp(`, slot ${free}$`) })).toBeTruthy()
    // It imports a card and lists the Library twice over.
  }, 15_000)

  it('opens the Import dialog from the list, and keeps the tray when it closes', async () => {
    const { user } = await renderSamples()
    const open = await screen.findByRole('button', { name: 'Import…' }, { timeout: 10_000 })
    expect(open.getAttribute('aria-haspopup')).toBe('dialog')
    expect(screen.queryByRole('dialog', { name: 'Import samples' })).toBeNull()
    await user.click(open)
    const dialog = screen.getByRole('dialog', { name: 'Import samples' })
    const file = new File([md7Wav(4800).slice()], 'Rim.wav', { type: 'audio/wav' })
    await user.upload(within(dialog).getByLabelText('Choose files or zips'), file)
    await within(dialog).findByText('Ready as-is')
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Import samples' })).toBeNull()
    // Behind it, the list has turned to what came in.
    expect(screen.getByRole('tab', { name: /^Just imported/ }).getAttribute('aria-selected')).toBe(
      'true',
    )
    await user.click(open)
    within(screen.getByRole('dialog', { name: 'Import samples' })).getByText('Ready as-is')
  })

  it('imports files dropped anywhere on the screen, and shows them as Just imported', async () => {
    await renderSamples()
    const list = await screen.findByRole('region', { name: 'Samples' }, { timeout: 10_000 })
    const file = new File([md7Wav(4800).slice()], 'Rim.wav', { type: 'audio/wav' })
    const dataTransfer = { types: ['Files'], items: [], files: [file], dropEffect: 'none' }
    fireEvent.dragOver(list, { dataTransfer })
    // The Import dialog opens to show where the files go.
    const dialog = screen.getByRole('dialog', { name: 'Import samples' })
    fireEvent.drop(list, { dataTransfer })
    await within(dialog).findByText('Ready as-is')
    const crate = await screen.findByRole('tab', { name: /^Just imported/ })
    expect(crate.getAttribute('aria-selected')).toBe('true')
    await waitFor(() => screen.getByRole('radio', { name: 'Rim' }))
  })

  it('opens the same Import dialog from the Pads screen, tray and all', async () => {
    const { user } = await renderSamples()
    await user.click(await screen.findByRole('button', { name: 'Import…' }, { timeout: 10_000 }))
    const file = new File([md7Wav(4800).slice()], 'Rim.wav', { type: 'audio/wav' })
    const dialog = screen.getByRole('dialog', { name: 'Import samples' })
    await user.upload(within(dialog).getByLabelText('Choose files or zips'), file)
    await within(dialog).findByText('Ready as-is')
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('link', { name: 'Pads' }))
    await user.click(await screen.findByRole('button', { name: 'Import…' }, { timeout: 10_000 }))
    expect(
      within(screen.getByRole('dialog', { name: 'Import samples' })).getByText('Ready as-is'),
    ).toBeTruthy()
  })
})
