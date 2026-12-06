import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { LIBRARY_VOICES } from '@/lib/patches/library/catalog'
import { decodeDx7VoiceSysex } from '@/lib/patches/sysex'
import { LibraryView } from './library-view'

// The bank files are read from disk (Vitest runs from the repository root). The app's tsconfig has
// no Node types, hence the declaration.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string): Uint8Array }
}
const readFile = (path: string) =>
  new Uint8Array(process.getBuiltinModule('node:fs').readFileSync(path))

beforeEach(() => {
  // Serves `public/` as the dev server does.
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(readFile(`public${url}`))),
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Each test renders the whole catalog's listbox first.
vi.setConfig({ testTimeout: 15_000 })

async function renderLibrary(device: FakeDevice = fakeDevice()) {
  render(
    <DeviceProvider device={device}>
      <LibraryView />
    </DeviceProvider>,
  )
  const list = await screen.findByRole('listbox', { name: 'Voices' }, { timeout: 10_000 })
  return { device, list, user: userEvent.setup() }
}

/** The open voice's name: the first heading, above its fit and settings. */
const heading = () => screen.getAllByRole('heading', { level: 3 })[0].textContent

describe('LibraryView', () => {
  it('says it is loading, then lists every voice with its bank and fit', async () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        <LibraryView />
      </DeviceProvider>,
    )
    expect(screen.getByRole('status').textContent).toBe('Loading the library…')
    const list = await screen.findByRole('listbox', { name: 'Voices' }, { timeout: 10_000 })
    expect(within(list).getAllByRole('option')).toHaveLength(LIBRARY_VOICES.length)
    expect(screen.getByText(`${LIBRARY_VOICES.length} voices`).getAttribute('role')).toBe('status')
    const piano = within(list).getAllByRole('option', { name: 'PIANO 1' })[0]
    expect(piano.getAttribute('aria-selected')).toBe('false')
    expect(document.getElementById(piano.getAttribute('aria-describedby')!)?.textContent).toBe(
      'FM-1 factory 1, 5 ignored',
    )
    expect(screen.getByText('Choose a voice to see its settings and export it.')).toBeTruthy()
  })

  it('searches and filters by collection, bank and fit', async () => {
    const { list, user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), 'brass')
    const brass = within(list).getAllByRole('option')
    expect(brass.length).toBeGreaterThan(1)
    for (const option of brass) expect(option.textContent?.toLowerCase()).toContain('brass')

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Collection' }), 'fm1')
    const bank = screen.getByRole('combobox', { name: 'Bank' })
    expect(
      within(bank)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['All banks', 'FM-1 factory 1', 'FM-1 factory 2', 'FM-1 factory 3', 'FM-1 factory 4'])
    await user.selectOptions(bank, 'fm1-2')
    expect(within(list).getAllByRole('option')).toHaveLength(
      LIBRARY_VOICES.filter((voice) => voice.bank === 'fm1-2').length,
    )

    await user.selectOptions(bank, '')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Collection' }), '')
    await user.click(screen.getByRole('switch', { name: 'Plays as written' }))
    const asWritten = LIBRARY_VOICES.filter((voice) => voice.fit.length === 0)
    expect(within(list).getAllByRole('option')).toHaveLength(asWritten.length)

    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), 'zzzz')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByText('No voices match.')).toBeTruthy()
  })

  it('is one tab stop moved with the arrow keys, Home and End, opening each voice', async () => {
    const { list, user } = await renderLibrary()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Bank' }), 'fm1-1')
    const options = within(list).getAllByRole('option')
    const fm1 = LIBRARY_VOICES.filter((voice) => voice.bank === 'fm1-1')

    // From the last filter, Tab reaches the list and the next Tab leaves it.
    screen.getByRole('switch', { name: 'Favourites only' }).focus()
    await user.tab()
    expect(document.activeElement).toBe(list)
    expect(list.hasAttribute('aria-activedescendant')).toBe(false)

    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect(heading()).toBe(fm1[0].name))
    expect(list.getAttribute('aria-activedescendant')).toBe(options[0].id)
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    await user.keyboard('{ArrowDown}{ArrowDown}')
    await waitFor(() => expect(heading()).toBe(fm1[2].name))
    await user.keyboard('{End}')
    await waitFor(() => expect(heading()).toBe(fm1.at(-1)!.name))
    expect(list.getAttribute('aria-activedescendant')).toBe(options.at(-1)!.id)
    await user.keyboard('{ArrowDown}')
    expect(list.getAttribute('aria-activedescendant')).toBe(options.at(-1)!.id)
    await user.keyboard('{Home}')
    await waitFor(() => expect(heading()).toBe(fm1[0].name))
    await user.keyboard('{PageDown}')
    await waitFor(() => expect(heading()).toBe(fm1[10].name))
    expect(document.activeElement).toBe(list)

    // A click opens a voice too.
    await user.click(options[4])
    await waitFor(() => expect(heading()).toBe(fm1[4].name))
    expect(screen.getByText(`Voice 5 of FM-1 factory 1, FM-1 factory presets`)).toBeTruthy()
  })

  it('names the settings the MD-7 ignores, and shows the voice’s DX7 settings', async () => {
    const { list, user } = await renderLibrary()
    await user.click(within(list).getAllByRole('option', { name: 'PIANO 1' })[0])
    const fit = await screen.findByRole('group', { name: 'MD-7 fit' })
    expect(
      within(fit)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Keyboard level scaling',
      'Keyboard rate scaling',
      'Velocity sensitivity',
      'LFO delay',
      'Key sync off',
    ])
    expect(await screen.findByRole('region', { name: 'Settings of PIANO 1' })).toBeTruthy()

    await user.click(screen.getByRole('switch', { name: 'Plays as written' }))
    await user.click(within(list).getAllByRole('option')[0])
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: 'MD-7 fit' })).getByText(
          'The MD-7 plays this voice as written.',
        ),
      ).toBeTruthy(),
    )
  })

  it('stars a voice, marks it in the list and lists only favourites on request', async () => {
    const { device, list, user } = await renderLibrary()
    const organ = within(list).getAllByRole('option', { name: 'ORGAN 1' })[0]
    await user.click(organ)
    const star = await screen.findByRole('button', { name: 'Favourite ORGAN 1' })
    expect(star.getAttribute('aria-pressed')).toBe('false')
    await user.click(star)
    expect(star.getAttribute('aria-pressed')).toBe('true')
    expect(device.libraryFavourites.items.has('fm1-1:1')).toBe(true)
    expect(document.getElementById(organ.getAttribute('aria-describedby')!)?.textContent).toBe(
      'FM-1 factory 1, 2 ignored, Favourite',
    )
    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(
      within(screen.getByRole('listbox', { name: 'Voices' }))
        .getAllByRole('option')
        .map((option) => option.id.split('-').slice(-2).join('-')),
    ).toEqual(['fm1-1:1'])
  })

  it('exports the voice and its bank as .syx downloads', async () => {
    const { device, list, user } = await renderLibrary()
    await user.click(within(list).getAllByRole('option', { name: 'ORGAN 1' })[0])
    await screen.findByRole('region', { name: 'Settings of ORGAN 1' })
    const actions = screen.getByRole('group', { name: 'Voice actions' })
    await user.click(within(actions).getByRole('button', { name: 'Export voice' }))
    await user.click(within(actions).getByRole('button', { name: 'Export bank' }))
    await waitFor(() => expect(device.downloads).toHaveLength(2))
    expect(device.downloads.map((file) => file.fileName)).toEqual([
      'ORGAN 1.syx',
      'FM-1 factory 1.syx',
    ])
    expect(decodeDx7VoiceSysex(device.downloads[0].bytes).voice.name.trim()).toBe('ORGAN 1')
    expect(device.downloads[1].bytes).toEqual(readFile('public/patch-library/fm1/fm1-1.syx'))
  })

  it('disables Send to MD-7, and a voice beyond the data sheet’s export, saying why', async () => {
    const { list, user } = await renderLibrary()
    const why = (button: HTMLElement) =>
      document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent

    await user.click(within(list).getAllByRole('option', { name: 'ORGAN 1' })[0])
    await screen.findByRole('region', { name: 'Settings of ORGAN 1' })
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Send to MD-7' })
    expect(send.disabled).toBe(true)
    expect(why(send)).toBe('The MD-7 can’t receive patches yet: its firmware reads no MIDI.')
    const voice = screen.getByRole<HTMLButtonElement>('button', { name: 'Export voice' })
    expect(voice.disabled).toBe(false)
    expect(voice.hasAttribute('aria-describedby')).toBe(false)

    await user.selectOptions(screen.getByRole('combobox', { name: 'Bank' }), 'fm1-1')
    await user.click(within(list).getByRole('option', { name: 'SYN LEAD 6' }))
    await screen.findByRole('region', { name: 'Settings of SYN LEAD 6' })
    expect(voice.disabled).toBe(true)
    expect(why(voice)).toBe(
      'This voice holds values beyond the DX7 data sheet, so it can’t be saved on its own. Export its bank instead.',
    )
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Export bank' }).disabled).toBe(
      false,
    )
  })

  it('reports a bank that can’t be downloaded as an alert', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('down', { status: 503 })),
    )
    const { list, user } = await renderLibrary()
    await user.click(within(list).getAllByRole('option', { name: 'ORGAN 1' })[0])
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The bank couldn’t be downloaded. Check the connection and try again.',
    )
    expect(screen.queryByRole('region', { name: 'Settings of ORGAN 1' })).toBeNull()
  })

  it('credits each collection with a link to its source and its licence', async () => {
    await renderLibrary()
    const credits = screen.getByRole('region', { name: 'Credits' })
    const links = within(credits).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      [
        'FM-1 factory presets(opens in a new tab)',
        'https://github.com/KingParamount/fm1-factory-presets',
      ],
      [
        'Aquanode Soundscapes(opens in a new tab)',
        'https://github.com/aquanodemusic/aquanode-soundscapes',
      ],
      ['AMY(opens in a new tab)', 'https://github.com/shorepine/amy'],
    ])
    for (const link of links) {
      expect(link.getAttribute('rel')).toBe('noreferrer')
      expect(link.getAttribute('target')).toBe('_blank')
    }
    expect(credits.textContent).toContain('CC0 1.0 public domain dedication · 4 banks')
    expect(credits.textContent).toContain('MIT licence · 28 banks')
  })
})
