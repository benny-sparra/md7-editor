import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { LIBRARY_BANKS, LIBRARY_VOICES } from '@/lib/patches/library/catalog'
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

// Each test renders the first page of the whole catalog first.
vi.setConfig({ testTimeout: 15_000 })

async function renderLibrary(device: FakeDevice = fakeDevice()) {
  render(
    <DeviceProvider device={device}>
      <LibraryView />
    </DeviceProvider>,
  )
  const table = await screen.findByRole('table', { name: 'Voices' }, { timeout: 10_000 })
  return { device, table, user: userEvent.setup() }
}

const sidebar = () => screen.getByRole('tree', { name: 'Collections and banks' })
const treeRow = (name: RegExp) => within(sidebar()).getByRole('treeitem', { name })
const items = () =>
  within(sidebar())
    .getAllByRole('treeitem')
    .map((row) => row.textContent)
const bodyRows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1)
const count = () => screen.getByText(/^[\d,]+ voices?$/)
const inBank = (bank: string) => LIBRARY_VOICES.filter((voice) => voice.bank === bank)

/** Opens a voice found by search, and waits for its DX7 settings. */
async function openVoice(user: ReturnType<typeof userEvent.setup>, query: string, name: string) {
  await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), query)
  await user.click(screen.getByRole('button', { name: `${name}: settings` }))
  return screen.findByRole('region', { name: `Settings of ${name}` })
}

describe('LibraryView', () => {
  it('says it is loading, then lists the voices a page at a time with their bank and fit', async () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        <LibraryView />
      </DeviceProvider>,
    )
    expect(screen.getByRole('status').textContent).toBe('Loading the library…')
    const table = await screen.findByRole('table', { name: 'Voices' }, { timeout: 10_000 })
    expect(count().textContent).toBe('1,171 voices')
    expect(count().getAttribute('role')).toBe('status')
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Favourite', 'No.', 'Name', 'Bank', 'MD-7 fit', 'Actions'])
    expect(bodyRows(table)).toHaveLength(200)
    expect(screen.getByText('Showing 200 of 1,171.')).toBeTruthy()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Show more voices' }))
    expect(bodyRows(table)).toHaveLength(400)

    await userEvent
      .setup()
      .type(screen.getByRole('searchbox', { name: 'Search voices' }), 'e.organ 1')
    const [organ] = bodyRows(table)
    expect(
      within(organ)
        .getAllByRole('cell')
        .slice(0, 4)
        .map((cell) => cell.textContent),
    ).toEqual(['', 'E.ORGAN 1', 'AMY 01', '2 ignored'])
    expect(within(organ).getByRole('rowheader').textContent).toBe('11')
    expect(screen.queryByRole('button', { name: 'Show more voices' })).toBeNull()
  })

  it('lists each collection down the side, closed, with voice counts', async () => {
    const { user } = await renderLibrary()
    expect(items()).toEqual(['All1,171', 'Aquanode Soundscapes275', 'AMY896'])
    expect(treeRow(/^All/).getAttribute('aria-selected')).toBe('true')
    const amy = treeRow(/^AMY/)
    expect(amy.getAttribute('aria-expanded')).toBe('false')
    expect(amy.getAttribute('aria-level')).toBe('1')

    // The chevron opens a collection without choosing it.
    await user.click(screen.getByTitle('Show AMY banks'))
    expect(amy.getAttribute('aria-expanded')).toBe('true')
    expect(items()).toHaveLength(3 + LIBRARY_BANKS.filter((bank) => bank.group === 'amy').length)
    expect(treeRow(/^AMY 01/).textContent).toBe('AMY 0132')
    expect(treeRow(/^AMY 01/).getAttribute('aria-level')).toBe('2')
    expect(treeRow(/^All/).getAttribute('aria-selected')).toBe('true')
    expect(count().textContent).toBe('1,171 voices')

    await user.click(screen.getByTitle('Hide AMY banks'))
    expect(items()).toEqual(['All1,171', 'Aquanode Soundscapes275', 'AMY896'])

    // Choosing a collection opens it as well; choosing one of its banks keeps it open.
    await user.click(amy)
    expect(amy.getAttribute('aria-selected')).toBe('true')
    expect(amy.getAttribute('aria-expanded')).toBe('true')
    expect(count().textContent).toBe('896 voices')
    await user.click(treeRow(/^AMY 02/))
    expect(treeRow(/^AMY 02/).getAttribute('aria-selected')).toBe('true')
    expect(count().textContent).toBe(`${inBank('amy-02').length} voices`)
  })

  it('moves through the sidebar as a tree, one tab stop, choosing with Enter or Space', async () => {
    const { user } = await renderLibrary()
    const all = treeRow(/^All/)
    expect(
      within(sidebar())
        .getAllByRole('treeitem')
        .filter((row) => row.tabIndex === 0),
    ).toEqual([all])

    all.focus()
    await user.keyboard('{ArrowDown}')
    const aquanode = treeRow(/^Aquanode Soundscapes/)
    expect(document.activeElement).toBe(aquanode)
    // Moving doesn't choose.
    expect(count().textContent).toBe('1,171 voices')
    await user.keyboard('{ArrowRight}')
    expect(aquanode.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(aquanode)
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(treeRow(/^Aquanode Presets 1/))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(document.activeElement).toBe(treeRow(/^Aquanode Presets 2/))
    expect(count().textContent).toBe(`${inBank('aquanode-2').length} voices`)
    const bankTable = screen.getByRole('table', { name: 'Voices' })
    // One bank: its name would repeat on every row, so the column goes, as on MD-7 patches.
    expect(within(bankTable).queryByRole('columnheader', { name: 'Bank' })).toBeNull()

    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(aquanode)
    await user.keyboard('{ArrowLeft}')
    expect(aquanode.getAttribute('aria-expanded')).toBe('false')
    expect(items()).toEqual(['All1,171', 'Aquanode Soundscapes275', 'AMY896'])

    await user.keyboard('{End}')
    expect(document.activeElement).toBe(treeRow(/^AMY/))
    await user.keyboard('{ArrowRight}{End}')
    expect(document.activeElement).toBe(treeRow(/^AMY 28/))
    await user.keyboard(' ')
    expect(count().textContent).toBe(`${inBank('amy-28').length} voices`)
    await user.keyboard('{Home}{Enter}')
    expect(document.activeElement).toBe(all)
    expect(count().textContent).toBe('1,171 voices')

    await user.tab()
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'About the DX7 libraries' }),
    )
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(all)
  })

  it('explains the libraries behind an info button', async () => {
    await renderLibrary()
    const about = screen.getByRole('button', { name: 'About the DX7 libraries' })
    const note = document.getElementById(about.getAttribute('popovertarget')!)!
    expect(note.getAttribute('role')).toBe('note')
    expect(note.textContent).toBe(
      'DX7 voices from other programmers’ libraries, to read and export as .syx for Dexed or a DX7. The MD-7 can’t receive them yet.',
    )
  })

  it('searches every bank from above the sidebar, which counts the matches', async () => {
    const { user } = await renderLibrary()
    await user.click(treeRow(/^AMY/))
    await user.click(treeRow(/^AMY 01/))
    const search = screen.getByRole('searchbox', { name: 'Search voices' })
    expect(
      sidebar().compareDocumentPosition(search) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy()

    // A new search looks in every bank, so the sidebar goes back to All.
    await user.type(search, 'organ')
    const organs = LIBRARY_VOICES.filter((voice) => /organ/i.test(voice.name))
    const inAmy = organs.filter((voice) => voice.bank.startsWith('amy-'))
    expect(treeRow(/^All/).getAttribute('aria-selected')).toBe('true')
    expect(count().textContent).toBe(`${organs.length} voices`)
    // The table is redrawn for each choice, so it's found afresh.
    expect(bodyRows(screen.getByRole('table', { name: 'Voices' }))).toHaveLength(organs.length)
    expect(treeRow(/^All/).textContent).toBe(`All${organs.length}`)
    expect(treeRow(/^AMY\d/).textContent).toBe(`AMY${inAmy.length}`)
    expect(treeRow(/^AMY 01/).textContent).toBe(
      `AMY 01${organs.filter((voice) => voice.bank === 'amy-01').length}`,
    )

    // Choosing a bank narrows the search to it, and typing on keeps it.
    await user.click(treeRow(/^AMY 01/))
    await user.type(search, ' 1')
    expect(treeRow(/^AMY 01/).getAttribute('aria-selected')).toBe('true')
    const narrowed = screen.getByRole('table', { name: 'Voices' })
    expect(within(narrowed).queryByRole('columnheader', { name: 'Bank' })).toBeNull()
    expect(bodyRows(narrowed).length).toBeLessThan(organs.length)
    for (const row of bodyRows(narrowed)) expect(row.textContent).toMatch(/organ.*1/i)
  })

  it('searches, and keeps only the voices the MD-7 plays as written or favourites', async () => {
    const { table, user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), 'bass')
    const bass = bodyRows(table)
    expect(bass.length).toBeGreaterThan(1)
    for (const row of bass) expect(row.textContent?.toLowerCase()).toContain('bass')

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await user.click(screen.getByRole('switch', { name: 'Plays as written' }))
    expect(count().textContent).toBe('162 voices')
    for (const row of bodyRows(table)) expect(row.textContent).toContain('Plays as written')

    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(count().textContent).toBe('0 voices')
    expect(within(table).getByText('No voices match.')).toBeTruthy()
  })

  it('folds a voice out beneath its row with its MD-7 fit and DX7 settings', async () => {
    const { table, user } = await renderLibrary()
    const settings = await openVoice(user, 'e.organ 1', 'E.ORGAN 1')
    const name = screen.getByRole('button', { name: 'E.ORGAN 1: settings' })
    expect(name.getAttribute('aria-expanded')).toBe('true')
    const details = document.getElementById(name.getAttribute('aria-controls')!)!
    expect(details.tagName).toBe('TR')
    expect(details.contains(settings)).toBe(true)
    expect(details.previousElementSibling).toBe(bodyRows(table)[0])
    expect(within(details).getByText('Voice 11 of AMY 01, AMY')).toBeTruthy()
    const fit = within(details).getByRole('group', { name: 'MD-7 fit' })
    expect(
      within(fit)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Keyboard level scaling', 'Key sync off'])

    await user.click(name)
    expect(name.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('region', { name: 'Settings of E.ORGAN 1' })).toBeNull()

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await openVoice(user, 'e. organ 5', 'E. ORGAN 5')
    expect(
      within(screen.getByRole('group', { name: 'MD-7 fit' })).getByText(
        'The MD-7 plays this voice as written.',
      ),
    ).toBeTruthy()
  })

  it('stars a voice in its row and lists only favourites on request', async () => {
    const { device, table, user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), 'e.organ 1')
    const star = screen.getByRole('button', { name: 'Favourite E.ORGAN 1' })
    expect(star.getAttribute('aria-pressed')).toBe('false')
    await user.click(star)
    expect(star.getAttribute('aria-pressed')).toBe('true')
    expect(device.libraryFavourites.items.has('amy-01:10')).toBe(true)

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(
      bodyRows(table).map(
        (row) => within(row).getByRole('button', { name: /settings/ }).textContent,
      ),
    ).toEqual(['E.ORGAN 1'])
  })

  it('exports the voice and its bank as .syx downloads, from its details or its menu', async () => {
    const { device, user } = await renderLibrary()
    await openVoice(user, 'e.organ 1', 'E.ORGAN 1')
    const actions = screen.getByRole('group', { name: 'Voice actions' })
    await user.click(within(actions).getByRole('button', { name: 'Export voice' }))
    await user.click(within(actions).getByRole('button', { name: 'Export bank' }))
    await waitFor(() => expect(device.downloads).toHaveLength(2))
    expect(device.downloads.map((file) => file.fileName)).toEqual(['E.ORGAN 1.syx', 'AMY 01.syx'])
    expect(decodeDx7VoiceSysex(device.downloads[0].bytes).voice.name.trim()).toBe('E.ORGAN 1')
    expect(device.downloads[1].bytes).toEqual(readFile('public/patch-library/amy/amy-01.syx'))

    // The row's menu has the same exports, without opening the voice.
    await user.click(screen.getByRole('button', { name: 'Actions for E.ORGAN 1' }))
    const menu = screen.getByRole('menu', { name: 'Actions for E.ORGAN 1' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Export voice',
      'Export bank',
      'Send to MD-7The MD-7 can’t receive patches yet: its firmware reads no MIDI.',
    ])
    await user.click(within(menu).getByRole('menuitem', { name: 'Export voice' }))
    await waitFor(() => expect(device.downloads).toHaveLength(3))
    expect(device.downloads[2].fileName).toBe('E.ORGAN 1.syx')
  })

  it('disables Send to MD-7, and a voice beyond the data sheet’s export, saying why', async () => {
    const { device, user } = await renderLibrary()
    const why = (button: HTMLElement) =>
      document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent

    await openVoice(user, 'e.organ 1', 'E.ORGAN 1')
    const actions = screen.getByRole('group', { name: 'Voice actions' })
    const send = within(actions).getByRole<HTMLButtonElement>('button', { name: 'Send to MD-7' })
    expect(send.disabled).toBe(true)
    expect(why(send)).toBe('The MD-7 can’t receive patches yet: its firmware reads no MIDI.')
    const voice = within(actions).getByRole<HTMLButtonElement>('button', { name: 'Export voice' })
    expect(voice.disabled).toBe(false)
    expect(voice.hasAttribute('aria-describedby')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Actions for E.ORGAN 1' }))
    const sendItem = screen.getByRole('menuitem', { name: 'Send to MD-7' })
    expect(sendItem.getAttribute('aria-disabled')).toBe('true')
    expect(why(sendItem)).toBe('The MD-7 can’t receive patches yet: its firmware reads no MIDI.')
    await user.click(sendItem)
    expect(device.downloads).toHaveLength(0)
    await user.keyboard('{Escape}')

    await user.click(treeRow(/^Aquanode Soundscapes/))
    await user.click(treeRow(/^Aquanode Presets 2/))
    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await openVoice(user, 'dx flute 2', 'DX Flute 2')
    const blocked = screen.getByRole<HTMLButtonElement>('button', { name: 'Export voice' })
    expect(blocked.disabled).toBe(true)
    const reason =
      'This voice holds values beyond the DX7 data sheet, so it can’t be saved on its own. Export its bank instead.'
    expect(why(blocked)).toBe(reason)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Export bank' }).disabled).toBe(
      false,
    )
    await user.click(screen.getByRole('button', { name: 'Actions for DX Flute 2' }))
    const exportItem = screen.getByRole('menuitem', { name: 'Export voice' })
    expect(exportItem.getAttribute('aria-disabled')).toBe('true')
    expect(why(exportItem)).toBe(reason)
  })

  it('reports a bank that can’t be downloaded as an alert', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('down', { status: 503 })),
    )
    const { user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), 'e.organ 1')
    await user.click(screen.getByRole('button', { name: 'E.ORGAN 1: settings' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The bank couldn’t be downloaded. Check the connection and try again.',
    )
    expect(screen.queryByRole('region', { name: 'Settings of E.ORGAN 1' })).toBeNull()
  })

  it('credits each collection with a link to its source and its licence', async () => {
    await renderLibrary()
    const credits = screen.getByRole('region', { name: 'Credits' })
    const links = within(credits).getAllByRole('link')
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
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
    expect(credits.textContent).toContain('CC0 1.0 public domain dedication · 10 banks')
    expect(credits.textContent).toContain('MIT licence · 28 banks')
  })
})
