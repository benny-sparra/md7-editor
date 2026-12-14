import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { emptyLoadInfo } from '@/lib/card/parse'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { readWavInfo } from '@/lib/wav/read'
import { suggestSampleRole } from '@/lib/workspace/roles'
import { typicalCard } from '@/test/fixtures/cards'
import { md7Wav } from '@/test/fixtures/wav'

// jsdom has no Web Audio, so conversion is replaced; its own tests live in `src/lib/wav/`.
const convert = vi.hoisted(() => vi.fn())
vi.mock('@/lib/wav/convert', () => ({ convertToMd7: convert }))

async function renderKit(
  device: FakeDevice = fakeDevice({
    seedSet: true,
    card: new MemoryCardStore(typicalCard().files),
  }),
) {
  window.history.replaceState(null, '', '/kit')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  return screen.findByRole('tabpanel', { name: /^All/ })
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('KitScreen', () => {
  it('names the steps and the crate rail', async () => {
    await renderKit()
    expect(screen.getByText('On the MD-7, these pads are played in Beat & Sampler.')).toBeTruthy()
    const steps = screen.getByRole('list', { name: 'How to build the kit' })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['1Pick a pad', '2Click a sample to put it there'])
    const rail = screen.getByRole('tablist', { name: 'Slot crates' })
    expect(
      within(rail)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['All9', 'Favourites0', 'Unused2'])
  })

  it('puts a clicked tile on the selected key', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    const empty = screen.getByRole('button', { name: 'G4: Empty' })
    expect(empty.className).toContain('key-cap-empty')
    await user.click(empty)
    await user.click(
      within(crate).getByRole('button', { name: 'Put slot 264, CONGA_LO.wav, on G4' }),
    )
    const filled = screen.getByRole('button', { name: 'G4: CONGA_LO.wav' })
    expect(filled.className).toContain('key-cap')
    expect(filled.className).not.toContain('key-cap-empty')
    expect(within(crate).getAllByText('On G4')).toHaveLength(1)
  })

  it('plays and picks keys from the computer keyboard, but not while typing a search', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    const c4 = screen.getByRole('button', { name: 'C4: KICK.wav' })
    const e4 = screen.getByRole('button', { name: 'E4: OHH.wav' })
    expect(e4.getAttribute('aria-keyshortcuts')).toBe('D Delete')

    await user.keyboard('{d>}')
    expect(e4.getAttribute('aria-pressed')).toBe('true')
    expect(e4.className).toContain('key-cap-lit')
    await user.keyboard('{/d}')
    expect(e4.className).not.toContain('key-cap-lit')

    await user.type(within(crate).getByRole('searchbox', { name: 'Search samples' }), 'a')
    expect(c4.getAttribute('aria-pressed')).toBe('false')
    expect(e4.getAttribute('aria-pressed')).toBe('true')
  })

  it('plays a pad on the MD-7 when asked to, and lets it go afterwards', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    const user = userEvent.setup()
    const midi = (await device.requestMidi()) as unknown as { sent: Uint8Array[] }
    const notes = () =>
      midi.sent
        .filter((message) => (message[0] & 0xf0) === 0x90 || (message[0] & 0xf0) === 0x80)
        .map((message) => [...message])
    const onMd7 = await screen.findByRole('radio', { name: 'MD-7' })
    const computer = screen.getByRole<HTMLInputElement>('radio', { name: 'Computer' })
    expect(computer.checked).toBe(true)
    // One tab stop, moved with Home and End as well as the arrows.
    act(() => computer.focus())
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(onMd7)

    await user.click(screen.getByRole('button', { name: 'C4: KICK.wav' }))
    await waitFor(() => expect(notes()[0]).toEqual([0x90, 60, 100]))
    // The note off follows once the sample has had time to play.
    await waitFor(() => expect(notes()[1]).toEqual([0x80, 60, 0]), { timeout: 4000 })
    await user.click(computer)
    await user.click(screen.getByRole('button', { name: 'C4: KICK.wav' }))
    await act(async () => {})
    expect(notes()).toHaveLength(2)

    act(() => device.md7.disconnect())
    expect(screen.queryByRole('radiogroup', { name: 'Sound from' })).toBeNull()
  })

  it('plays along with the MD-7: velocity sets the level and letting go cuts the sample', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    const user = userEvent.setup()
    const computer = await screen.findByRole<HTMLInputElement>('radio', { name: 'Computer' })
    expect(computer.checked).toBe(true)
    // The kit's samples are decoded ahead, in the player's own audio context.
    await waitFor(() => expect(device.audio).toHaveLength(1))
    const [context] = device.audio

    act(() => device.md7.press(60, 64))
    await waitFor(() => expect(context.sources).toHaveLength(1))
    expect(context.gains[0].gain.value).toBeCloseTo(64 / 127)
    expect(screen.getByRole('button', { name: 'C4: KICK.wav' }).className).toContain('key-cap-lit')
    act(() => device.md7.release(60))
    expect(context.sources[0].stopped).toBe(true)

    expect(screen.queryByText(/^Octave/)).toBeNull()

    // Octave-shifted notes aren't kit keys, but light their key in the octave's colour.
    act(() => device.md7.press(48))
    await act(async () => {})
    expect(context.sources).toHaveLength(1)
    const c4 = screen.getByRole('button', { name: 'C4: KICK.wav' })
    expect(c4.className).toContain('key-cap-lit')
    expect(c4.className).toContain('key-octave-down-1')
    expect(screen.getByText(/^Octave [−-]1$/)).toBeTruthy()
    act(() => device.md7.release(48))
    expect(c4.className).not.toContain('key-cap-lit')
    expect(screen.queryByText(/^Octave/)).toBeNull()

    await user.click(screen.getByRole('radio', { name: 'MD-7' }))
    act(() => device.md7.press(60))
    await act(async () => {})
    expect(context.sources).toHaveLength(1)
  })

  it('narrows the crate by name, path or slot number', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    expect(within(crate).getByRole('status').textContent).toBe('9 samples.')
    const search = within(crate).getByRole('searchbox', { name: 'Search samples' })

    await user.type(search, 'conga')
    expect(within(crate).getAllByRole('listitem')).toHaveLength(2)
    expect(within(crate).getByRole('status').textContent).toBe('2 of 9 samples match.')

    // Every word must match, each anywhere: here the folder and the name.
    await user.clear(search)
    await user.type(search, 'perc  CONGA')
    expect(within(crate).getAllByRole('listitem')).toHaveLength(2)

    await user.clear(search)
    await user.type(search, 'kits/808')
    expect(within(crate).getAllByRole('listitem')).toHaveLength(5)

    await user.clear(search)
    await user.type(search, '266')
    expect(within(crate).getByRole('status').textContent).toBe('1 of 9 samples matches.')
    expect(
      within(crate).getByRole('button', { name: 'Put slot 266, BREAK_96.wav, on C4' }),
    ).toBeTruthy()

    await user.clear(search)
    await user.type(search, 'zzz')
    expect(within(crate).queryByRole('list')).toBeNull()
    expect(within(crate).getByText('No samples match.')).toBeTruthy()
  })

  it('uploads audio into the sample list, to be put on a pad like any other', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    await user.type(within(crate).getByRole('searchbox', { name: 'Search samples' }), 'zzz')
    within(crate).getByRole('button', { name: 'Upload audio…' })
    const picker = crate.querySelector<HTMLInputElement>('input[type="file"]')!

    await user.upload(picker, [
      new File([md7Wav(4800).slice()], 'ZAP.wav', { type: 'audio/wav' }),
      new File([md7Wav(2400).slice()], 'BOP.wav', { type: 'audio/wav' }),
    ])
    // The search is cleared so the new samples show, and no pad has changed.
    await waitFor(() => expect(within(crate).getByRole('status').textContent).toBe('11 samples.'))
    expect(screen.getByText(/^Added 2 samples\./)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /: ZAP\.wav$/ })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'G4: Empty' }))
    await user.click(within(crate).getByRole('button', { name: /ZAP\.wav, on G4$/ }))
    await screen.findByRole('button', { name: 'G4: ZAP.wav' })

    // The same file again takes no second slot.
    await user.upload(picker, new File([md7Wav(4800).slice()], 'ZAP.wav', { type: 'audio/wav' }))
    await screen.findByText('That audio is already in the sample list.')
    expect(within(crate).getByRole('status').textContent).toBe('11 samples.')
  })

  it('converts a file that is not a WAV on its way into the list', async () => {
    const bytes = md7Wav(2400)
    const header = readWavInfo(bytes)
    if (header.status !== 'ok') throw new Error('bad fixture')
    convert.mockResolvedValue({ status: 'ok', bytes, info: header.info })
    const crate = await renderKit()
    const user = userEvent.setup()
    const picker = crate.querySelector<HTMLInputElement>('input[type="file"]')!

    await user.upload(picker, new File(['ID3'], 'ZAP.mp3', { type: 'audio/mpeg' }))
    await within(crate).findByRole('button', { name: /ZAP\.wav, on C4$/ })
    expect(convert).toHaveBeenCalledOnce()
  })

  it('says so when a file can’t be decoded, and adds nothing', async () => {
    convert.mockResolvedValue({ status: 'error', code: 'decode-failed' })
    const crate = await renderKit()
    const user = userEvent.setup()
    const picker = crate.querySelector<HTMLInputElement>('input[type="file"]')!

    await user.upload(picker, new File(['not audio'], 'BAD.flac', { type: 'audio/flac' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The browser couldn’t decode this file.',
    )
    expect(within(crate).getByRole('status').textContent).toBe('9 samples.')
  })

  it('disables the search, and says why, while the Set has no samples', async () => {
    const device = fakeDevice()
    // A first visit's set comes with the example kit, so this one is made empty.
    await device.sets.put({
      id: 'empty',
      name: 'Empty',
      createdAt: 0,
      updatedAt: 0,
      info: emptyLoadInfo(),
      files: {},
      origin: { kind: 'new' },
    })
    const crate = await renderKit(device)
    const search = within(crate).getByRole<HTMLInputElement>('searchbox', {
      name: 'Search samples',
    })
    expect(search.disabled).toBe(true)
    expect(document.getElementById(search.getAttribute('aria-describedby')!)?.textContent).toBe(
      'No samples in this Set yet. Upload audio from your computer to start.',
    )
    within(crate).getByRole('button', { name: 'Upload audio…' })
  })

  it('moves between crates with the arrow keys', async () => {
    await renderKit()
    const user = userEvent.setup()
    screen.getByRole('tab', { name: /^All/ }).focus()
    await user.keyboard('{End}')
    const unused = await screen.findByRole('tabpanel', { name: /^Unused/ })
    expect(within(unused).getAllByRole('listitem')).toHaveLength(2)
    await user.keyboard('{ArrowUp}')
    const favourites = await screen.findByRole('tabpanel', { name: /^Favourites/ })
    await waitFor(() => expect(within(favourites).getByText(/^No favourite slots/)).toBeTruthy())
  })
  it("clears a key from its menu, and only the chosen key's menu is a tab stop", async () => {
    await renderKit()
    const user = userEvent.setup()
    const menus = screen.getAllByRole('button', { name: /^Key .* actions$/ })
    expect(menus).toHaveLength(7)
    expect(menus.filter((menu) => menu.tabIndex === 0).map((menu) => menu.ariaLabel)).toEqual([
      'Key C4 actions',
    ])
    await user.click(screen.getByRole('button', { name: 'Key D4 actions' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(
      expect.arrayContaining(['Play', 'Clear key']),
    )
    const menu = screen.getByRole('menu', { name: 'Key D4 actions' })
    await user.click(within(menu).getByRole('menuitem', { name: 'Clear key' }))
    expect(screen.getByRole('button', { name: 'D4: Empty' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Key D4 actions' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: /^Slot on/ })).toBeNull()
  })

  it('tags the Library sample on a key from its menu', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Key C4 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Tags…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tags for KICK.wav' })
    const field = await within(dialog).findByRole('textbox', { name: 'New tag' })
    await waitFor(() => expect(document.activeElement).toBe(field))
    await user.keyboard('boom{Enter}')
    await within(dialog).findByText('Tagged 1 sample boom.')
    expect(within(dialog).getByRole<HTMLInputElement>('checkbox', { name: 'boom' }).checked).toBe(
      true,
    )
    const kick = (await device.library.list()).find((sample) => sample.name === 'KICK')
    expect(kick?.tags).toContain('boom')
  })
})

describe('KitScreen fill from tags', () => {
  /**
   * Gives each Library sample the role its name suggests, as the Samples screen would, and tags the
   * percussion `perc` and the rest `808`.
   */
  async function giveRoles(device: FakeDevice) {
    for (const sample of await device.library.list()) {
      const role = suggestSampleRole(sample)
      await device.library.update(sample.id, {
        tags: [role === 'perc' ? 'perc' : '808'],
        ...(role ? { role } : {}),
      })
    }
  }

  it('fills the keys from a layout, then swaps one for another sample of its role', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    await giveRoles(device)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Fill from tags…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Fill the kit from tags' })
    const plan = await within(dialog).findByRole('list')
    const rows = within(plan).getAllByRole('listitem')
    expect(rows).toHaveLength(13)
    expect(rows[0].textContent).toBe('C4KickKICK')
    expect(rows[1].textContent).toBe('C♯4RimStays as it is: nothing with the role Rim')
    expect(within(dialog).getByRole('combobox', { name: 'Layout' })).toBeTruthy()
    within(dialog).getByRole('group', { name: 'Filter by tag' })

    // The kit-folder tag narrows the source to the drums.
    await user.click(within(dialog).getByRole('button', { name: /^perc, 3 samples/ }))
    expect(within(plan).getAllByRole('listitem')[0].textContent).toContain('Stays as it is')
    await user.click(within(dialog).getByRole('button', { name: /^perc, 3 samples/ }))

    await user.click(within(dialog).getByRole('button', { name: 'Shuffle' }))
    within(dialog).getByText('Picked at random.')
    await user.click(within(dialog).getByRole('button', { name: 'In order' }))

    await user.click(within(dialog).getByRole('button', { name: 'Fill the kit' }))
    await screen.findByText(/^Filled 5 keys from the Library\./)
    expect(screen.queryByRole('dialog')).toBeNull()
    screen.getByRole('button', { name: 'C4: KICK.wav' })
    screen.getByRole('button', { name: 'D♯4: CLAP.wav' })

    await user.click(screen.getByRole('button', { name: 'Key C4 actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Swap for another kick' }))
    await screen.findByText('Nothing else with the role Kick in the Library to swap in.')
  })

  it('prints a sheet of the kit keys and user patches', async () => {
    await renderKit()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    await userEvent.setup().click(screen.getByRole('button', { name: 'Print kit sheet' }))
    expect(print).toHaveBeenCalledOnce()

    // The sheet shows only in print, so jsdom, which has no stylesheet, shows it all along.
    const sheet = screen.getByRole('region', { name: /: kit sheet$/ })
    const row = (table: HTMLElement, header: string) =>
      within(table)
        .getByRole('rowheader', { name: header })
        .closest('tr')!
        .textContent?.replace(header, '')
    const keys = within(sheet).getByRole('table', { name: 'Kit keys' })
    expect(within(keys).getAllByRole('row')).toHaveLength(14)
    expect(row(keys, 'C4')).toBe('258KICK.wavAs recordedWhole sample0.60 s')
    expect(row(keys, 'F4')).toContain('CONGA_HI.wav-5 st -12 ct')
    expect(row(keys, 'F♯4')).toMatch(/^266BREAK_96\.wavAs recorded0\.05–\d\.\d\d\d\.\d\d s$/)
    expect(row(keys, 'G4')).toBe('Empty')

    const patches = within(sheet).getByRole('table', { name: 'User patches' })
    expect(within(patches).getAllByRole('row')).toHaveLength(10)
    expect(row(patches, '264')).toMatch(/^CONGA_LO\.wavkits\/perc\/CONGA_LO\.wavNone/)
    expect(row(patches, '258')).toContain('C4')
  })

  it('narrows the crate to a tag or a role of the samples behind its slots', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    await giveRoles(device)
    // Coming back to the Kit screen, as from the Samples screen where the tags were given.
    cleanup()
    const crate = await renderKit(device)
    const user = userEvent.setup()
    const select = await screen.findByRole<HTMLSelectElement>('combobox', {
      name: 'Only slots with',
    })
    await waitFor(() => expect(select.options.length).toBeGreaterThan(1))
    // The Set's tags and roles with how many slots carry each; the break has neither.
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'Any tag or role',
      '808 (6)',
      'perc (3)',
      'Kick (1)',
      'Snare (1)',
      'Clap (1)',
      'Closed hat (1)',
      'Open hat (1)',
      'Percussion (3)',
    ])
    expect(
      [...select.querySelectorAll('optgroup')].map((group) => group.getAttribute('label')),
    ).toEqual(['Tags', 'Roles'])

    // From the keyboard: the select is the next tab stop after the crate rail.
    screen.getByRole('tab', { name: /^All/ }).focus()
    await user.tab()
    expect(document.activeElement).toBe(select)
    await user.selectOptions(select, 'perc (3)')
    within(crate).getByText('3 of 9 samples match.')
    const tiles = () =>
      within(crate)
        .getAllByRole('button', { name: /^Put slot/ })
        .map((tile) => tile.getAttribute('aria-label')!.split(', ')[1])
    expect(tiles()).toEqual(['CONGA_HI.wav', 'CONGA_LO.wav', 'SHAKER.wav'])

    await user.selectOptions(select, 'Kick (1)')
    expect(tiles()).toEqual(['KICK.wav'])
    // With the Unused crate too: the kick is on a key.
    await user.click(screen.getByRole('tab', { name: /^Unused/ }))
    await screen.findByText('No slots in this crate match Kick.')

    await user.selectOptions(select, 'Any tag or role')
    within(screen.getByRole('tabpanel', { name: /^Unused/ })).getByText('2 samples.')
  })

  it('says why it can’t fill while no sample has a role', async () => {
    await renderKit()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Fill from tags…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Fill the kit from tags' })
    await within(dialog).findByRole('list')
    within(dialog).getByText('No sample in the Library has a tag yet, so any sample can go in.')
    const fill = within(dialog).getByRole('button', { name: 'Fill the kit' })
    expect(fill.getAttribute('aria-disabled')).toBe('true')
    expect(
      document.getElementById(fill.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toMatch(/^No sample in the Library has a role yet/)
    await user.click(fill)
    expect(screen.getByRole('dialog', { name: 'Fill the kit from tags' })).toBeTruthy()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
