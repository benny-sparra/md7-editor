import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { emptyLoadInfo } from '@/lib/card/parse'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { suggestSampleRole } from '@/lib/workspace/roles'
import { typicalCard } from '@/test/fixtures/cards'
import '@/test/all-screens'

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
  return screen.findByRole('region', { name: 'Samples' })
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
  it('shows the chosen pad over the pads, and steps through them', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    const pad = screen.getByRole('region', { name: 'KICK' })
    within(pad).getByText('Pad C4 · Slot 258')
    within(pad).getByRole('toolbar', { name: 'Pads' })
    within(crate).getByText('Click one to put it on C4.')
    expect(
      within(screen.getByRole('tablist', { name: 'Slot crates' }))
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['All9', 'Unused2'])

    await user.click(screen.getByRole('button', { name: 'Next pad' }))
    expect(
      screen.getByRole('button', { name: 'C♯4: SNARE.wav' }).getAttribute('aria-pressed'),
    ).toBe('true')
    // Back past the first is the last, which is empty: nothing to edit or star.
    await user.click(screen.getByRole('button', { name: 'Previous pad' }))
    await user.click(screen.getByRole('button', { name: 'Previous pad' }))
    const empty = screen.getByRole('region', { name: 'Empty' })
    within(empty).getByText('Pad C5')
    within(empty).getByText('Click a sample below to put it on C5')
    expect(within(empty).queryByRole('button', { name: 'Favourite' })).toBeNull()
  })

  it('makes the upper keys as tall as the lower ones', async () => {
    await renderKit()
    for (const name of ['C4: KICK.wav', 'C♯4: SNARE.wav']) {
      expect(screen.getByRole('button', { name }).classList.contains('h-28')).toBe(true)
    }
  })

  it('stars a sample from the list or the chosen pad, and narrows to the starred', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    const only = within(crate).getByRole('switch', { name: 'Favourites only' })
    await user.click(only)
    within(crate).getByText(/^No favourites here/)
    await user.click(only)
    await user.click(within(crate).getByRole('button', { name: 'Favourite SNARE.wav' }))
    await user.click(screen.getByRole('button', { name: 'Favourite' }))
    await user.click(only)
    await waitFor(() =>
      expect(within(crate).getByRole('status').textContent).toBe('2 of 9 samples match.'),
    )
    // Both are on keys, so none is left with Unused too.
    await user.click(screen.getByRole('tab', { name: /^Unused/ }))
    within(crate).getByText(/^No favourites here/)
  })

  it('edits the chosen pad’s sample in a dialog, which follows the computer keys', async () => {
    await renderKit()
    const user = userEvent.setup()
    const edit = screen.getByRole('button', { name: 'Edit KICK' })
    expect(edit.getAttribute('aria-haspopup')).toBe('dialog')
    await user.click(edit)
    const dialog = screen.getByRole('dialog', { name: 'KICK' })
    within(dialog).getByRole('slider', { name: 'Trim start' })
    expect(within(dialog).queryByRole('button', { name: 'Next pad' })).toBeNull()

    // They choose and play pads from here too; one with nothing on it says so.
    await user.keyboard('w')
    expect(screen.getByRole('dialog', { name: 'SNARE' })).toBe(dialog)
    within(dialog).getByRole('region', { name: 'Edit SNARE.wav' })
    await user.keyboard('g')
    expect(screen.getByRole('dialog', { name: 'Empty' })).toBe(dialog)
    within(dialog).getByText('There’s no sample on G4 to edit.')
    await user.keyboard('a')
    expect(screen.getByRole('dialog', { name: 'KICK' })).toBe(dialog)

    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit KICK' }))
  })

  it('says why an empty pad has nothing to edit', async () => {
    await renderKit()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'G4: Empty' }))
    const edit = screen.getByRole('button', { name: 'Edit' })
    expect(edit.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(edit.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Click a sample below to put it on G4',
    )
    await user.click(edit)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks before another pad loses an unsaved edit', async () => {
    await renderKit()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit KICK' }))
    await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
    const editor = await screen.findByRole('group', { name: 'Edit audio' }, { timeout: 10_000 })
    await user.click(await within(editor).findByRole('button', { name: 'Effects' }))
    await user.click(screen.getByRole('menuitem', { name: 'Reverse' }))

    // Keeping the edit leaves the pad alone.
    await user.keyboard('w')
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    screen.getByRole('dialog', { name: 'KICK' })
    screen.getByRole('group', { name: 'Edit audio' })

    // A browser gives focus back to the editor as the question closes; jsdom leaves it there.
    within(editor).getByRole('button', { name: 'Effects' }).focus()
    // Letting it go moves on, with the editor still open.
    await user.keyboard('w')
    await user.click(screen.getByRole('button', { name: 'Discard and close' }))
    expect(screen.getByRole('dialog', { name: 'SNARE' })).toBeTruthy()
    expect(screen.getByRole('slider', { name: 'Trim start' })).toBeTruthy()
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

  it('runs a line along the chosen pad’s wave while a clicked pad plays', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    const user = userEvent.setup()
    const playhead = () => document.querySelector<HTMLElement>('[data-playhead]')
    expect(playhead()).toBeNull()
    await user.click(screen.getByRole('button', { name: 'C♯4: SNARE.wav' }))
    const snare = screen.getByRole('region', { name: 'SNARE' })
    await waitFor(() => expect(playhead()?.hidden).toBe(false))
    expect(snare.contains(playhead())).toBe(true)
    // The wave is lit as far as it has played.
    const played = playhead()!.previousElementSibling as HTMLElement
    // The kit player may have an audio context of its own, with nothing playing in it.
    const context = device.audio.find(({ sources }) => sources.length > 0)!
    const covered = () => Number(/inset\(-2rem ([\d.]+)%/.exec(played.style.clipPath)?.[1])
    await waitFor(() => expect(covered()).toBe(100))
    context.currentTime += 0.01
    await waitFor(() => expect(covered()).toBeLessThan(100))

    // Another pad's wave isn't the one playing.
    await user.click(screen.getByRole('button', { name: 'Next pad' }))
    expect(playhead()).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Previous pad' }))
    expect(playhead()).not.toBeNull()
    act(() => context.sources[0].end())
    expect(playhead()).toBeNull()
  })

  it('plays along with the MD-7: velocity sets the level and letting go cuts the sample', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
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
  })

  it('sends a ring out from a pad each time it is struck, in the octave it plays in', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    await waitFor(() => expect(device.audio).toHaveLength(1))
    const user = userEvent.setup()
    const ring = (name: string) =>
      screen.getByRole('button', { name }).parentElement!.querySelector('[data-ripple]')
    const kick = 'C4: KICK.wav'
    expect(document.querySelector('[data-ripple]')).toBeNull()

    await user.click(screen.getByRole('button', { name: kick }))
    const clicked = ring(kick)!
    expect(clicked.getAttribute('aria-hidden')).toBe('true')
    expect(clicked.className).toContain('key-octave-0')
    // A new element each time, so the animation starts over.
    await user.click(screen.getByRole('button', { name: kick }))
    expect(ring(kick)).not.toBe(clicked)

    await user.keyboard('d')
    expect(ring('E4: OHH.wav')).not.toBeNull()

    // A tap too quick to light the pad still shows, in the colour of its octave.
    act(() => {
      device.md7.press(48)
      device.md7.release(48)
    })
    expect(ring(kick)!.className).toContain('key-octave-down-1')
  })

  it('sends no ring out from a pad with nothing to play', async () => {
    await renderKit()
    const user = userEvent.setup()
    const empty = screen.getAllByRole('button', { name: /: Empty$/ })[0]
    await user.click(empty)
    expect(empty.getAttribute('aria-pressed')).toBe('true')
    expect(document.querySelector('[data-ripple]')).toBeNull()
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
      'No samples in this Set yet. Import some from your computer to start.',
    )
  })

  it('moves between crates with the arrow keys', async () => {
    await renderKit()
    const user = userEvent.setup()
    screen.getByRole('tab', { name: /^All/ }).focus()
    await user.keyboard('{End}')
    const unused = await screen.findByRole('tabpanel', { name: /^Unused/ })
    expect(within(unused).getAllByRole('listitem')).toHaveLength(2)
    await user.keyboard('{ArrowLeft}')
    const all = await screen.findByRole('tabpanel', { name: /^All/ })
    expect(within(all).getAllByRole('listitem')).toHaveLength(9)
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

describe('KitScreen tags and roles', () => {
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

  it('swaps a key for another sample of its role, or says there is none', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await renderKit(device)
    await giveRoles(device)
    // Coming back to the screen, as from the Samples screen where the roles were given.
    cleanup()
    await renderKit(device)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Key C4 actions' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Swap for another kick' }))
    expect(
      await screen.findByText('Nothing else with the role Kick in the Library to swap in.'),
    ).toBeTruthy()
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
})
