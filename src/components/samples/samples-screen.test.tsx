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

  it('steps through the list from the chosen sample, and folds out a slot’s editor', async () => {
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
    const bar = screen.getByRole('button', { name: 'Edit KICK' })
    expect(bar.getAttribute('aria-expanded')).toBe('true')
    await user.click(bar)
    expect(screen.queryByRole('slider', { name: 'Trim start' })).toBeNull()
    expect(document.activeElement).toBe(bar)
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
    // With no slot, the row under it opens the audio editor in a dialog instead.
    screen.getByRole('button', { name: 'Edit audio of Clap…' })
    const slot = screen.getByRole('combobox', { name: 'Slot for Clap' }) as HTMLSelectElement
    const free = slot.value
    await user.click(screen.getByRole('button', { name: 'Add to slot' }))
    await user.click(screen.getByRole('tab', { name: /^In this set/ }))
    expect(await screen.findByRole('radio', { name: new RegExp(`, slot ${free}$`) })).toBeTruthy()
    // It imports a card and lists the Library twice over.
  }, 15_000)

  it('slides the import drawer out from the list and back', async () => {
    const { user } = await renderSamples()
    const toggle = await screen.findByRole('button', { name: 'Import' }, { timeout: 10_000 })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('region', { name: 'Import samples' })).toBeNull()
    await user.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const drawer = screen.getByRole('region', { name: 'Import samples' })
    within(drawer).getByLabelText('Choose files or zips')
    await user.click(toggle)
    expect(screen.queryByRole('region', { name: 'Import samples' })).toBeNull()
  })

  it('imports files dropped anywhere on the screen, and shows them as Just imported', async () => {
    await renderSamples()
    const list = await screen.findByRole('region', { name: 'Samples' }, { timeout: 10_000 })
    const file = new File([md7Wav(4800).slice()], 'Rim.wav', { type: 'audio/wav' })
    const dataTransfer = { types: ['Files'], items: [], files: [file], dropEffect: 'none' }
    fireEvent.dragOver(list, { dataTransfer })
    // The drawer opens to show where the files go.
    const drawer = screen.getByRole('region', { name: 'Import samples' })
    fireEvent.drop(list, { dataTransfer })
    await within(drawer).findByText('Ready as-is')
    const crate = await screen.findByRole('tab', { name: /^Just imported/ })
    expect(crate.getAttribute('aria-selected')).toBe('true')
    await waitFor(() => screen.getByRole('radio', { name: 'Rim' }))
  })
})
