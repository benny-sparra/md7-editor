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

const onCopy = vi.fn(async (name: string) => ({ ok: true as const, name }))

async function renderLibrary(device: FakeDevice = fakeDevice()) {
  render(
    <DeviceProvider device={device}>
      <LibraryView onCopy={onCopy} />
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
  it('copies a voice to My patches from its menu, and says so', async () => {
    const { user } = await renderLibrary()
    const [first] = LIBRARY_VOICES
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), first.name)
    const menu = screen.getAllByRole('button', { name: `Actions for ${first.name}` })[0]
    await user.click(menu)
    const open = screen.getByRole('menu', { name: `Actions for ${first.name}` })
    await user.click(within(open).getByRole('menuitem', { name: 'Copy to My patches' }))
    expect(
      await screen.findByText(`Copied ${first.name} to My patches, on the MD-7 patches tab.`),
    ).toBeTruthy()
    expect(onCopy).toHaveBeenCalledWith(
      first.name,
      expect.objectContaining({ algorithm: expect.any(Number) }),
    )
  })

  it('says it is loading, then lists the voices a page at a time with their bank and fit', async () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        <LibraryView onCopy={onCopy} />
      </DeviceProvider>,
    )
    expect(screen.getByRole('status').textContent).toBe('Loading the library…')
    const table = await screen.findByRole('table', { name: 'Voices' }, { timeout: 10_000 })
    expect(count().textContent).toBe('339 voices')
    expect(count().getAttribute('role')).toBe('status')
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Favourite', 'No.', 'Name', 'Bank', 'MD-7 fit', 'Actions'])
    expect(bodyRows(table)).toHaveLength(200)
    expect(screen.getByText('Showing 200 of 339.')).toBeTruthy()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Show more voices' }))
    expect(bodyRows(table)).toHaveLength(339)
    expect(screen.queryByRole('button', { name: 'Show more voices' })).toBeNull()

    await userEvent
      .setup()
      .type(screen.getByRole('searchbox', { name: 'Search voices' }), '60-s organ')
    const [organ] = bodyRows(table)
    expect(
      within(organ)
        .getAllByRole('cell')
        .slice(0, 4)
        .map((cell) => cell.textContent),
    ).toEqual(['', '60-S ORGAN', 'AMY 01', '1 ignored'])
    expect(within(organ).getByRole('rowheader').textContent).toBe('4')
  })

  it('lists each collection down the side, closed, with voice counts', async () => {
    const { user } = await renderLibrary()
    expect(items()).toEqual(['All339', 'Aquanode Soundscapes275', 'AMY64'])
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
    expect(count().textContent).toBe('339 voices')

    await user.click(screen.getByTitle('Hide AMY banks'))
    expect(items()).toEqual(['All339', 'Aquanode Soundscapes275', 'AMY64'])

    // Choosing a collection opens it as well; choosing one of its banks keeps it open.
    await user.click(amy)
    expect(amy.getAttribute('aria-selected')).toBe('true')
    expect(amy.getAttribute('aria-expanded')).toBe('true')
    expect(count().textContent).toBe('64 voices')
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
    expect(count().textContent).toBe('339 voices')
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
    expect(items()).toEqual(['All339', 'Aquanode Soundscapes275', 'AMY64'])

    await user.keyboard('{End}')
    expect(document.activeElement).toBe(treeRow(/^AMY/))
    await user.keyboard('{ArrowRight}{End}')
    expect(document.activeElement).toBe(treeRow(/^AMY 02/))
    await user.keyboard(' ')
    expect(count().textContent).toBe(`${inBank('amy-02').length} voices`)
    await user.keyboard('{Home}{Enter}')
    expect(document.activeElement).toBe(all)
    expect(count().textContent).toBe('339 voices')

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
      'DX7 voices from other programmers’ libraries. Copy one to My patches to play and change it, or export it as .syx for Dexed or a DX7. The MD-7 can’t receive them yet.',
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
    await user.type(search, 'bass')
    const basses = LIBRARY_VOICES.filter((voice) => /bass/i.test(voice.name))
    const inAmy = basses.filter((voice) => voice.bank.startsWith('amy-'))
    expect(treeRow(/^All/).getAttribute('aria-selected')).toBe('true')
    expect(count().textContent).toBe(`${basses.length} voices`)
    // The table is redrawn for each choice, so it's found afresh.
    expect(bodyRows(screen.getByRole('table', { name: 'Voices' }))).toHaveLength(basses.length)
    expect(treeRow(/^All/).textContent).toBe(`All${basses.length}`)
    expect(treeRow(/^AMY\d/).textContent).toBe(`AMY${inAmy.length}`)
    expect(treeRow(/^AMY 01/).textContent).toBe(
      `AMY 01${basses.filter((voice) => voice.bank === 'amy-01').length}`,
    )

    // Choosing a bank narrows the search to it, and typing on keeps it.
    await user.click(treeRow(/^AMY 01/))
    await user.type(search, ' 3')
    expect(treeRow(/^AMY 01/).getAttribute('aria-selected')).toBe('true')
    const narrowed = screen.getByRole('table', { name: 'Voices' })
    expect(within(narrowed).queryByRole('columnheader', { name: 'Bank' })).toBeNull()
    expect(bodyRows(narrowed).length).toBeLessThan(basses.length)
    for (const row of bodyRows(narrowed)) expect(row.textContent).toMatch(/bass.*3/i)
  })

  it('searches, and keeps only the voices the MD-7 plays as written or favourites', async () => {
    const { table, user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), 'bass')
    const bass = bodyRows(table)
    expect(bass.length).toBeGreaterThan(1)
    for (const row of bass) expect(row.textContent?.toLowerCase()).toContain('bass')

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await user.click(screen.getByRole('switch', { name: 'Plays as written' }))
    expect(count().textContent).toBe('143 voices')
    for (const row of bodyRows(table)) expect(row.textContent).toContain('Plays as written')

    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(count().textContent).toBe('0 voices')
    expect(within(table).getByText('No voices match.')).toBeTruthy()
  })

  it('folds a voice out beneath its row, with the settings the MD-7 ignores behind a button', async () => {
    const { table, user } = await renderLibrary()
    const settings = await openVoice(user, '60-s organ', '60-S ORGAN')
    const name = screen.getByRole('button', { name: '60-S ORGAN: settings' })
    expect(name.getAttribute('aria-expanded')).toBe('true')
    const details = document.getElementById(name.getAttribute('aria-controls')!)!
    expect(details.tagName).toBe('TR')
    expect(details.contains(settings)).toBe(true)
    expect(details.previousElementSibling).toBe(bodyRows(table)[0])
    // Exports and Send are in the row's menu, not the panel.
    expect(within(details).queryByRole('button', { name: /^Export/ })).toBeNull()

    const ignored = within(details).getByRole('button', { name: '1 setting the MD-7 ignores' })
    expect(ignored.getAttribute('aria-expanded')).toBe('false')
    expect(document.getElementById(ignored.getAttribute('aria-controls')!)).toBeNull()
    await user.click(ignored)
    expect(ignored.getAttribute('aria-expanded')).toBe('true')
    const list = document.getElementById(ignored.getAttribute('aria-controls')!)!
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['LFO delay'])
    await user.click(ignored)
    expect(document.getElementById(ignored.getAttribute('aria-controls')!)).toBeNull()

    // The close icon, as the sample editor has, folds it away and hands focus back to the name.
    await user.click(within(details).getByRole('button', { name: 'Close' }))
    expect(name.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('region', { name: 'Settings of 60-S ORGAN' })).toBeNull()
    expect(document.activeElement).toBe(name)

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await openVoice(user, 'dx fullflu', 'DX FULLFLU')
    expect(screen.getByText('The MD-7 plays this voice as written.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /the MD-7 ignores$/ })).toBeNull()
  })

  it('stars a voice in its row and lists only favourites on request', async () => {
    const { device, table, user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), '60-s organ')
    const star = screen.getByRole('button', { name: 'Favourite 60-S ORGAN' })
    expect(star.getAttribute('aria-pressed')).toBe('false')
    await user.click(star)
    expect(star.getAttribute('aria-pressed')).toBe('true')
    expect(device.libraryFavourites.items.has('amy-01:3')).toBe(true)

    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(
      bodyRows(table).map(
        (row) => within(row).getByRole('button', { name: /settings/ }).textContent,
      ),
    ).toEqual(['60-S ORGAN'])
  })

  it('exports the voice and its bank as .syx downloads from its menu', async () => {
    const { device, user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), '60-s organ')
    await user.click(screen.getByRole('button', { name: 'Actions for 60-S ORGAN' }))
    const menu = screen.getByRole('menu', { name: 'Actions for 60-S ORGAN' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Copy to My patches',
      'Export voice',
      'Export bank',
      'Send to MD-7The MD-7 can’t receive patches yet: its firmware reads no MIDI.',
    ])
    await user.click(within(menu).getByRole('menuitem', { name: 'Export voice' }))
    await user.click(screen.getByRole('button', { name: 'Actions for 60-S ORGAN' }))
    await user.click(screen.getByRole('menuitem', { name: 'Export bank' }))
    await waitFor(() => expect(device.downloads).toHaveLength(2))
    expect(device.downloads.map((file) => file.fileName)).toEqual(['60-S ORGAN.syx', 'AMY 01.syx'])
    expect(decodeDx7VoiceSysex(device.downloads[0].bytes).voice.name.trim()).toBe('60-S ORGAN')
    expect(device.downloads[1].bytes).toEqual(readFile('public/patch-library/amy/amy-01.syx'))
  })

  it('disables Send to MD-7, and a voice beyond the data sheet’s export, saying why', async () => {
    const { device, user } = await renderLibrary()
    const why = (item: HTMLElement) =>
      document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent

    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), '60-s organ')
    await user.click(screen.getByRole('button', { name: 'Actions for 60-S ORGAN' }))
    const send = screen.getByRole('menuitem', { name: 'Send to MD-7' })
    expect(send.getAttribute('aria-disabled')).toBe('true')
    expect(why(send)).toBe('The MD-7 can’t receive patches yet: its firmware reads no MIDI.')
    expect(
      screen.getByRole('menuitem', { name: 'Export voice' }).hasAttribute('aria-disabled'),
    ).toBe(false)
    await user.click(send)
    expect(device.downloads).toHaveLength(0)
    await user.keyboard('{Escape}')

    // Once its bank is loaded, a voice past the data sheet says it can only go with its bank.
    await user.clear(screen.getByRole('searchbox', { name: 'Search voices' }))
    await openVoice(user, 'dx flute 2', 'DX Flute 2')
    await user.click(screen.getByRole('button', { name: 'Actions for DX Flute 2' }))
    const exportItem = screen.getByRole('menuitem', { name: 'Export voice' })
    expect(exportItem.getAttribute('aria-disabled')).toBe('true')
    expect(why(exportItem)).toBe(
      'This voice holds values beyond the DX7 data sheet, so it can’t be saved on its own. Export its bank instead.',
    )
    expect(
      screen.getByRole('menuitem', { name: 'Export bank' }).hasAttribute('aria-disabled'),
    ).toBe(false)
  })

  it('reports a bank that can’t be downloaded as an alert', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('down', { status: 503 })),
    )
    const { user } = await renderLibrary()
    await user.type(screen.getByRole('searchbox', { name: 'Search voices' }), '60-s organ')
    await user.click(screen.getByRole('button', { name: '60-S ORGAN: settings' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The bank couldn’t be downloaded. Check the connection and try again.',
    )
    expect(screen.queryByRole('region', { name: 'Settings of 60-S ORGAN' })).toBeNull()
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
    expect(credits.textContent).toContain('MIT licence · 2 banks')
  })
})
