import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { KIT_EMPTY, MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'
import { DeviceProvider } from '@/lib/device/device-provider'
import { brokenCard, typicalCard } from '@/test/fixtures/cards'
import App from './App'

/** Waits for the lazily loaded screen to replace its loading status. */
async function screenLoaded() {
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
}

async function renderApp(device: FakeDevice, route = 'card') {
  window.history.replaceState(null, '', `/${route}`)
  const rendered = render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  await screenLoaded()
  return rendered
}

/** Waits for the emulator's demo card, which the app opens on load, to finish loading. */
async function cardOpened() {
  await waitFor(() => {
    expect(screen.queryByText('Opening…')).toBeNull()
    expect(screen.queryByText('Open the MD-7’s SD card to use this screen.')).toBeNull()
    expect(screen.queryByText(/Reading \d+ WAV/)).toBeNull()
  })
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('App shell', () => {
  it('shows the virtual MD-7 and its toggle, and no unsupported notice', async () => {
    await renderApp(fakeDevice())
    expect(screen.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Virtual MD-7' })).toBeTruthy()
    expect(screen.getByRole('complementary', { name: 'Virtual MD-7' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('loads each screen when it is first visited', async () => {
    window.history.replaceState(null, '', '/patches')
    render(
      <DeviceProvider device={fakeDevice()}>
        <App />
      </DeviceProvider>,
    )
    expect(screen.getByRole('status').textContent).toBe('Loading…')
    expect(await screen.findByRole('heading', { level: 2, name: 'Factory patches' })).toBeTruthy()
    expect(screen.queryByText('Loading…')).toBeNull()
  })

  it('moves old #patches links to /patches and switches screens from the nav', async () => {
    window.history.replaceState(null, '', '/?emulator=1#patches')
    render(
      <DeviceProvider device={fakeDevice()}>
        <App />
      </DeviceProvider>,
    )
    expect(await screen.findByRole('heading', { level: 2, name: 'Factory patches' })).toBeTruthy()
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/patches?emulator=1',
    )
    await userEvent.setup().click(screen.getByRole('link', { name: 'Kit' }))
    await waitFor(() => expect(window.location.pathname).toBe('/kit'))
    expect(window.location.search).toBe('?emulator=1')
  })

  it('explains when the browser has no directory picker', async () => {
    const device = { ...fakeDevice(), cardSupport: { picker: false, opfs: true, move: false } }
    await renderApp(device as FakeDevice)
    expect(screen.getByRole('alert').textContent).toMatch(/Use Chrome or Edge/)
    const open = screen.getByRole('button', { name: 'Open demo card' })
    expect(open).toHaveProperty('disabled', true)
    expect(open.getAttribute('aria-describedby')).toBe('card-unsupported')
  })
})

describe('Card screen', () => {
  it('groups the issues of a broken card and fixes some of them', async () => {
    const store = new MemoryCardStore(brokenCard().files)
    const user = userEvent.setup()
    await renderApp(fakeDevice({ card: store }))
    await cardOpened()

    const errors = screen.getByRole('region', { name: /Errors: won’t work/ })
    expect(within(errors).getByText('The file missing/GONE.wav isn’t on the card.')).toBeTruthy()
    expect(screen.getByRole('region', { name: /Warnings/ })).toBeTruthy()
    expect(screen.getByRole('region', { name: /Notes/ })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Remove the leftover file' }))
    await waitFor(async () => expect(await store.exists(MANIFEST_TMP_PATH)).toBe(false))

    await user.click(screen.getByRole('button', { name: 'Clear slot 259' }))
    expect(screen.queryByText('The file missing/GONE.wav isn’t on the card.')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Save to card' }))
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull())
    const saved = JSON.parse(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
    expect(saved.slots.map((record: { slot: number }) => record.slot)).not.toContain(259)
  })

  it('backs the card up before the first save and lists the kept manifest', async () => {
    const user = userEvent.setup()
    const device = fakeDevice({ card: new MemoryCardStore(brokenCard().files, { label: 'SD' }) })
    await renderApp(device)
    await cardOpened()
    expect(screen.queryByText('Manifests kept in this browser')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Clear slot 259' }))
    await user.click(screen.getByRole('button', { name: 'Save to card' }))
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull())

    expect(device.downloads.map((download) => download.fileName)).toEqual([
      expect.stringMatching(/^SD-backup-.+\.zip$/),
    ])
    expect(screen.getByText(/the card was backed up to SD-backup-/)).toBeTruthy()
    // The list follows the snapshot store, so the kept manifest shows without a manual refresh.
    expect(await screen.findByText('Manifests kept in this browser')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Download backup (.zip)' }))
    await waitFor(() => expect(device.downloads).toHaveLength(2))
  })

  it('says there are no problems on a good card', async () => {
    await renderApp(fakeDevice({ card: new MemoryCardStore(typicalCard().files) }))
    await cardOpened()
    expect(screen.getByText(/No problems found/)).toBeTruthy()
  })
})

describe('Kit screen', () => {
  it('lays out 13 pads, moves with arrow keys and clears with Delete', async () => {
    const store = new MemoryCardStore(typicalCard().files)
    const user = userEvent.setup()
    await renderApp(fakeDevice({ card: store }), 'kit')
    await cardOpened()

    const pads = within(screen.getByRole('toolbar', { name: 'Kit keys' })).getAllByRole('button')
    expect(pads).toHaveLength(13)
    expect(pads[0].getAttribute('aria-label')).toBe('C4: KICK.wav')

    pads[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(pads[1])
    await user.keyboard('{Delete}')
    expect(pads[1].getAttribute('aria-label')).toBe('C♯4: Empty')

    await user.click(screen.getByRole('link', { name: 'Card' }))
    await user.click(screen.getByRole('button', { name: 'Save to card' }))
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull())
    const saved = JSON.parse(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
    expect(saved.kit[1]).toBe(KIT_EMPTY)
  })

  it('lights the pad the MD-7 plays', async () => {
    const device = fakeDevice({ card: new MemoryCardStore(typicalCard().files) })
    await renderApp(device, 'kit')
    await cardOpened()
    await waitFor(() => expect(screen.getByText('MD-7 connected')).toBeTruthy())
    act(() => device.md7.press(62, 90))
    const pad = screen.getByRole('button', { name: /^D4:/ })
    expect(pad.className).toContain('key-cap-lit')
  })
})

describe('Samples screen', () => {
  it('clears a slot used by two keys from both keys', async () => {
    const files = typicalCard().files
    const manifest = JSON.parse(String(files[0][1]))
    manifest.kit[12] = 258
    files[0] = [MANIFEST_PATH, JSON.stringify(manifest, null, 2)]
    const store = new MemoryCardStore(files)
    const user = userEvent.setup()
    await renderApp(fakeDevice({ card: store }), 'samples')
    await waitFor(() => screen.getByRole('button', { name: 'Clear slot 258' }))
    await user.click(screen.getByRole('button', { name: 'Clear slot 258' }))
    await user.click(screen.getByRole('link', { name: 'Card' }))
    await user.click(screen.getByRole('button', { name: 'Save to card' }))
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).toBeNull())
    const saved = JSON.parse(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
    expect(saved.kit[0]).toBe(KIT_EMPTY)
    expect(saved.kit[12]).toBe(KIT_EMPTY)
  })

  it('shows end = 0 as end of file and edits the trim from the keyboard', async () => {
    const user = userEvent.setup()
    await renderApp(fakeDevice({ card: new MemoryCardStore(typicalCard().files) }), 'samples')
    await cardOpened()
    await user.click(screen.getByRole('button', { name: 'Trim and tune slot 258' }))
    const end = screen.getByRole('slider', { name: 'Trim end' })
    expect(end.getAttribute('aria-valuetext')).toBe('End of file')
    const start = screen.getByRole('slider', { name: 'Trim start' })
    start.focus()
    await user.keyboard('{ArrowRight}')
    expect(Number(start.getAttribute('aria-valuenow'))).toBeGreaterThan(0)
    expect(screen.getByText('Unsaved changes')).toBeTruthy()
  })
})

describe('Patches screen', () => {
  it('lists 258 patches, finds piano and keeps favourites', async () => {
    const device = fakeDevice()
    const user = userEvent.setup()
    const { unmount } = await renderApp(device, 'patches')
    expect(await screen.findByText('258 patches')).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'piano')
    const list = screen.getByRole('list', { name: 'Patches' })
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0)
    const first = within(list).getAllByRole('button', { name: /^Favourite / })[0]
    await user.click(first)
    await waitFor(() => expect(first.getAttribute('aria-pressed')).toBe('true'))
    unmount()

    await renderApp(device, 'patches')
    await user.click(await screen.findByRole('checkbox', { name: 'Favourites only' }))
    await waitFor(() => expect(screen.getByText('1 patch')).toBeTruthy())
  })

  it('disables Send to MD-7 and says why', async () => {
    await renderApp(fakeDevice(), 'patches')
    const send = screen.getAllByRole('button', { name: /^Send .* to the MD-7$/ })[0]
    expect(send).toHaveProperty('disabled', true)
    expect(send.getAttribute('aria-describedby')).toBeTruthy()
    const note = document.getElementById(send.getAttribute('aria-describedby')!)
    expect(note?.textContent).toMatch(/Needs firmware update/)
  })
})

describe('Firmware-gated screens', () => {
  it.each(['sound', 'effects', 'settings'])(
    'disables every %s control and links to the firmware issue',
    async (route) => {
      await renderApp(fakeDevice(), route)
      const controls = [...screen.queryAllByRole('slider'), ...screen.queryAllByRole('combobox')]
      const gated = controls.filter((control) => !control.closest('aside'))
      expect(gated.length).toBeGreaterThan(3)
      for (const control of gated) {
        expect(control).toHaveProperty('disabled', true)
        const ids = control.getAttribute('aria-describedby')?.split(' ') ?? []
        const description = ids.map((id) => document.getElementById(id)?.textContent).join(' ')
        expect(description).toMatch(/Needs firmware update/)
        expect(description).toMatch(/Needs:/)
        expect(control.id && document.querySelector(`label[for="${control.id}"]`)).toBeTruthy()
      }
      const link = screen.getByRole('link', { name: /Follow the firmware request/ })
      expect(link.getAttribute('href')).toBe(
        'https://github.com/moriarty486/md7_sound_engine_amy/issues/1',
      )
    },
  )
})

describe('MD-7 link on the Kit screen', () => {
  it('lights keys the virtual MD-7 plays, counts them and logs them', async () => {
    const device = fakeDevice({ card: new MemoryCardStore(typicalCard().files) })
    // Old /monitor links land on the Kit screen.
    await renderApp(device, 'monitor')
    await waitFor(() => expect(window.location.pathname).toBe('/kit'))
    const user = userEvent.setup()
    await cardOpened()
    await waitFor(() => expect(screen.getByText(/Connected: listening/)).toBeTruthy())
    const key = screen.getByRole('button', { name: 'Virtual MD-7 key E4' })
    await user.pointer({ keys: '[MouseLeft>]', target: key })
    expect(screen.getByRole('button', { name: /^E4:/ }).className).toContain('key-cap-lit')
    await user.pointer({ keys: '[/MouseLeft]', target: key })
    expect(screen.getByRole('button', { name: /^E4:/ }).className).not.toContain('key-cap-lit')
    expect(screen.getByTestId('monitor-count').textContent).toBe('1')

    // The log opens from the footer.
    await user.click(screen.getByRole('button', { name: /^MIDI log/ }))
    const log = screen.getByRole('dialog', { name: 'MIDI message log' })
    expect(within(log).getByText('Note on E4, velocity 100')).toBeTruthy()
    expect(within(log).getByText('Note off E4')).toBeTruthy()
  })

  it('closes the virtual MD-7 window and reopens it from the header', async () => {
    await renderApp(fakeDevice(), 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Close the virtual MD-7' }))
    expect(screen.queryByRole('complementary', { name: 'Virtual MD-7' })).toBeNull()
    const toggle = screen.getByRole('button', { name: 'Virtual MD-7' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await user.click(toggle)
    expect(screen.getByRole('complementary', { name: 'Virtual MD-7' })).toBeTruthy()
  })
})

describe('Footer', () => {
  it('links to the project', async () => {
    await renderApp(fakeDevice(), 'card')
    const footer = screen.getByRole('contentinfo')
    expect(
      within(footer)
        .getByRole('link', { name: /GitHub/ })
        .getAttribute('href'),
    ).toBe('https://github.com/benny-sparra/md7-editor')
    expect(
      within(footer)
        .getByRole('link', { name: /Report an issue/ })
        .getAttribute('href'),
    ).toBe('https://github.com/benny-sparra/md7-editor/issues/new')
  })
})
