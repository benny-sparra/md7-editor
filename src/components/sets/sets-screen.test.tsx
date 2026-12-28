import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { zipSync } from 'fflate'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { setFromCard } from '@/hooks/test/set-harness'
import { DeviceProvider } from '@/lib/device/device-provider'
import { brokenCard, typicalCard } from '@/test/fixtures/cards'
import { exportSetZip } from '@/lib/sets/export-zip'
import { emptySet, SET_FIXTURE_TIME, typicalSet } from '@/test/fixtures/sets'

async function renderSets(device: FakeDevice) {
  window.history.replaceState(null, '', '/')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  return screen.findByRole('list', { name: 'Your sets' })
}

/** A device with the typical card's Set and an empty one, the typical Set the newer. */
async function twoSets() {
  const device = fakeDevice()
  await device.sets.put(emptySet())
  await setFromCard(device, typicalCard(), { updatedAt: SET_FIXTURE_TIME + 1 })
  return device
}

const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('SetsScreen', () => {
  it('welcomes you under its heading, with the three steps as a list', async () => {
    await renderSets(await twoSets())
    expect(
      screen.getByRole('heading', { level: 2, name: 'Welcome to the MD-7 Editor' }),
    ).toBeTruthy()
    expect(screen.getByText(/^On the MD-7, a set’s samples and kit are used in /)).toBeTruthy()
    const steps = screen.getByRole('list', { name: 'Getting started' })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.match(/[A-Z][a-z]+/)?.[0]),
    ).toEqual(['Learn', 'Build', 'Apply'])
  })

  it('opens the MD-7 Screen window from the Learn step, using the keyboard', async () => {
    await renderSets(await twoSets())
    const user = userEvent.setup()
    const hero = screen.getByRole('region', { name: 'Welcome to the MD-7 Editor' })
    const open = within(hero).getByRole('button', { name: 'Open MD-7 Screen' })
    expect(open.getAttribute('aria-pressed')).toBeNull()

    open.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('complementary', { name: 'MD-7 Screen' })
    // Pressing it again keeps the guide open; the nav's toggle closes it.
    await user.click(open)
    expect(screen.getByRole('complementary', { name: 'MD-7 Screen' })).toBeTruthy()
  })

  it('plays the active set’s pads from the welcome, as one tab stop', async () => {
    const device = await twoSets()
    await renderSets(device)
    const user = userEvent.setup()
    await waitFor(() => expect(radio('typical').checked).toBe(true))
    const hero = screen.getByRole('region', { name: 'Welcome to the MD-7 Editor' })
    const toolbar = within(hero).getByRole('toolbar', { name: 'Play the active set’s pads' })
    const pads = within(toolbar).getAllByRole('button')
    expect(pads).toHaveLength(13)
    expect(pads.filter((pad) => pad.tabIndex === 0)).toHaveLength(1)
    const full = pads.findIndex((pad) => pad.getAttribute('aria-disabled') === 'false')
    expect(pads[full]!.textContent).toMatch(/^[A-G]♯?#?\d: .+/)

    act(() => pads[0]!.focus())
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(pads[12])
    await user.keyboard('{Home}{ArrowRight}')
    expect(document.activeElement).toBe(pads[1])

    act(() => pads[full]!.focus())
    await user.keyboard('{Enter}')
    await waitFor(() => expect(device.audio[0]?.sources).toHaveLength(1))
  })

  it('says when the active set has no pads to play', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet())
    await renderSets(device)
    const toolbar = await screen.findByRole('toolbar', { name: 'Play the active set’s pads' })
    expect(screen.getByText('Put samples on this set’s pads to play them here.')).toBeTruthy()
    const pads = within(toolbar).getAllByRole('button')
    expect(pads.every((pad) => pad.getAttribute('aria-disabled') === 'true')).toBe(true)
    expect(pads[0]!.textContent).toBe('C4: Empty')
  })

  it('pauses the welcome’s animation from the keyboard', async () => {
    await renderSets(await twoSets())
    const user = userEvent.setup()
    act(() => screen.getByRole('button', { name: 'Pause the animation' }).focus())
    await user.keyboard('{Enter}')
    expect(screen.getByRole('button', { name: 'Play the animation' })).toBe(document.activeElement)
  })

  it('draws each set’s record with a groove for each sample, hidden from screen readers', async () => {
    const list = await renderSets(await twoSets())
    const [typical, empty] = within(list)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('[data-set-record]')!)
    expect(typical!.getAttribute('aria-hidden')).toBe('true')
    expect(typical!.querySelectorAll('[data-groove]').length).toBeGreaterThan(0)
    expect(empty!.querySelectorAll('[data-groove]')).toHaveLength(0)
    // The grooves take the samples' shapes once the Library has been read.
    const drawn = () => typical!.querySelector('[data-groove]')!.getAttribute('d')
    const before = drawn()
    await waitFor(() => expect(drawn()).not.toBe(before))
  })

  it('has only Your sets under the welcome with no card open, with the ways to open one in its menu', async () => {
    const list = await renderSets(await twoSets())
    expect(
      within(screen.getByRole('main'))
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Welcome to the MD-7 Editor', 'Your sets'])
    expect(list.closest('section')!.lastElementChild).toBe(list)
    const more = screen.getByRole('button', { name: 'More set and card actions' })
    await userEvent.setup().click(more)
    expect(screen.getAllByRole('menuitem').map((item) => item.firstChild?.textContent)).toEqual([
      'New set from card',
      'New set from zip',
      'Open card',
      'Open MD-7’s card over USB',
    ])
  })

  it('keeps to Your sets under the welcome with a card open, its checks inside the panel', async () => {
    const device = fakeDevice({
      card: new MemoryCardStore(brokenCard().files),
      seedSet: true,
    })
    const list = await renderSets(device)
    const checks = await screen.findByRole('region', { name: 'Card checks' }, { timeout: 5000 })
    expect(list.closest('section')!.contains(checks)).toBe(true)
    expect(
      within(screen.getByRole('main'))
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Welcome to the MD-7 Editor', 'Your sets'])
  })

  it('has Apply to card only on the set picked', async () => {
    const list = await renderSets(await twoSets())
    const user = userEvent.setup()
    await waitFor(() => expect(radio('typical').checked).toBe(true))
    const apply = () => within(list).getByRole('button', { name: 'Apply to card' }).closest('li')
    expect(apply()).toBe(radio('typical').closest('li'))
    await user.click(radio('Empty'))
    await waitFor(() => expect(apply()).toBe(radio('Empty').closest('li')))
  })

  it('shows and hides the active set’s problems in its item, from the keyboard', async () => {
    const device = fakeDevice()
    await setFromCard(device, brokenCard())
    const list = await renderSets(device)
    const user = userEvent.setup()
    const problems = await within(list).findByRole('button', { name: /^\d+ problems to look at$/ })
    expect(problems.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('region', { name: 'Set checks' })).toBeNull()

    problems.focus()
    await user.keyboard('{Enter}')
    const checks = within(list).getByRole('region', { name: 'Set checks' })
    expect(problems.getAttribute('aria-expanded')).toBe('true')
    expect(problems.getAttribute('aria-controls')).toBe(checks.id)

    await user.keyboard('{Enter}')
    expect(screen.queryByRole('region', { name: 'Set checks' })).toBeNull()
  })

  it('lists each set as an item with its samples, last update, slots and kit keys', async () => {
    const list = await renderSets(await twoSets())
    const items = within(list).getAllByRole('listitem')
    expect(
      items.map((item) => within(item).getByRole('radio').getAttribute('aria-labelledby')),
    ).toHaveLength(2)
    expect(items.map((item) => item.querySelector('label')?.textContent)).toEqual([
      'typical',
      'Empty',
    ])
    expect(within(items[0]!).getByText(/^\d+ samples$/)).toBeTruthy()
    const empty = items[1]!
    expect(within(empty).getByText('0 samples')).toBeTruthy()
    expect(within(empty).getByText('Last updated:')).toBeTruthy()
    expect(
      within(empty)
        .getAllByRole('definition')
        .map((gauge) => gauge.textContent),
      // The `/102` shown is hidden from screen readers, which hear `0 of 102` instead.
    ).toEqual(['0/102 of 102', '0/13 of 13'])
    expect(
      within(empty)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Slots used', 'Pads'])
    expect(within(empty).getByRole('button', { name: 'Actions for Empty' })).toBeTruthy()
  })

  it('makes a set active from the radio group, moved with the arrow keys', async () => {
    await renderSets(await twoSets())
    const user = userEvent.setup()
    await waitFor(() => expect(radio('typical').checked).toBe(true))
    radio('typical').focus()
    await user.keyboard('{ArrowDown}')
    await waitFor(() => expect(radio('Empty').checked).toBe(true))
    expect(document.activeElement).toBe(radio('Empty'))
    expect(screen.getByRole('button', { name: 'Set: Empty' })).toBeTruthy()
  })

  it('makes a new set from the name dialog, which takes focus and saves on Enter', async () => {
    await renderSets(await twoSets())
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'New set' }))
    const dialog = screen.getByRole('dialog', { name: 'New set' })
    const field = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Name' })
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('New set')
    // Only the action sits in the footer; the header's Close and Escape dismiss it.
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeTruthy()
    await user.clear(field)
    expect(within(dialog).getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true)
    await user.type(field, 'Drums{Enter}')
    await waitFor(() => expect(radio('Drums').checked).toBe(true))
    expect(screen.queryByRole('dialog', { name: 'New set' })).toBeNull()
  })

  it('renames, duplicates and exports the active set', async () => {
    const device = await twoSets()
    await renderSets(device)
    const user = userEvent.setup()
    await waitFor(() => expect(radio('typical').checked).toBe(true))

    await user.click(screen.getByRole('button', { name: 'Actions for typical' }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    const rename = screen.getByRole('dialog', { name: 'Rename typical' })
    const field = within(rename).getByRole('textbox', { name: 'Name' })
    await user.clear(field)
    await user.type(field, 'Live kit')
    await user.click(within(rename).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(radio('Live kit').checked).toBe(true))

    await user.click(screen.getByRole('button', { name: 'Actions for Live kit' }))
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate' }))
    const copy = screen.getByRole('dialog', { name: 'Duplicate Live kit' })
    expect(within(copy).getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value).toBe(
      'Live kit copy',
    )
    await user.click(within(copy).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(radio('Live kit copy').checked).toBe(true))

    await user.click(screen.getByRole('button', { name: 'Actions for Live kit copy' }))
    await user.click(screen.getByRole('menuitem', { name: 'Export (.zip)' }))
    await waitFor(() =>
      expect(device.downloads.map((download) => download.fileName)).toEqual(['Live kit copy.zip']),
    )
  })

  it('asks before deleting a set, saying its audio is kept', async () => {
    const device = await twoSets()
    await renderSets(device)
    const user = userEvent.setup()
    await waitFor(() => expect(radio('typical').checked).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Actions for typical' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete typical?' })
    expect(dialog.textContent).toMatch(/Its audio stays in the Library/)
    // The close button takes the first focus, so Enter never deletes by accident.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(within(dialog).getByRole('button', { name: 'Delete set' }))
    await waitFor(() => expect(screen.queryByRole('radio', { name: 'typical' })).toBeNull())
    expect(radio('Empty').checked).toBe(true)
    expect(await device.library.list()).not.toHaveLength(0)
  })

  it('says what New set from card will do before asking for a card', async () => {
    const device = await twoSets()
    const open = vi.spyOn(device, 'openCard')
    await renderSets(device)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'More set and card actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'New set from card' }))
    // The emulated device opens its own card on start; only that call is allowed.
    const opened = open.mock.calls.length
    const dialog = screen.getByRole('dialog', { name: 'New set from card' })
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy()
    const steps = within(dialog).getByRole('list', { name: 'What happens' })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      '01Switch the MD-7 off, take out its SD card and put it in your computer’s card reader.',
      '02You’ll be asked for a folder: choose the card itself, not a folder inside it.',
      '03Each WAV its load_info.json uses is copied into the Library.',
      '04A new set named after the card is made with the same slots and kit, then made active.',
      '05Nothing on the card is changed.',
    ])
    // The action takes the first focus; the footer has no Cancel, and Close leaves.
    const choose = within(dialog).getByRole('button', { name: 'Choose card…' })
    expect(document.activeElement).toBe(choose)
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).toBeNull()
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog', { name: 'New set from card' })).toBeNull()
    expect(open).toHaveBeenCalledTimes(opened)
  })

  it('imports a zip as a new set from the keyboard, announcing what it did', async () => {
    const device = await twoSets()
    const { set, library } = await typicalSet()
    const zip = await exportSetZip(set, library)
    await renderSets(device)
    const user = userEvent.setup()
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    // The file input is hidden and out of the tab order: New set's menu is the one route to it.
    const input = screen.getByLabelText<HTMLInputElement>('Zip file to import as a new set')
    expect(input.hidden).toBe(true)
    expect(input.accept).toBe('.zip,application/zip')
    screen.getByRole('button', { name: 'More set and card actions' }).focus()
    await user.keyboard('{Enter}')
    screen.getAllByRole('menuitem')[0]!.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'New set from zip' }))
    await user.keyboard('{Enter}')
    expect(pick).toHaveBeenCalledTimes(1)
    expect(pick.mock.contexts[0]).toBe(input)

    fireEvent.change(input, {
      target: { files: [new File([zip.slice().buffer], 'typical.zip')] },
    })
    // `typical` is taken, so the new set is numbered; it becomes active.
    expect(screen.getByRole('status').textContent).toBe('Importing the zip…')
    const done = await screen.findByText('Imported typical (2) as a new set.')
    expect(done.closest('[role="status"]')).toBeTruthy()
    await waitFor(() => expect(radio('typical (2)').checked).toBe(true))
  })

  it('makes a set from New set, or another way from the arrow beside it', async () => {
    await renderSets(await twoSets())
    const user = userEvent.setup()
    const main = screen.getByRole('button', { name: 'New set' })
    const arrow = screen.getByRole('button', { name: 'More set and card actions' })
    // The two halves are next to each other in the tab order, the arrow a menu button.
    main.focus()
    await user.tab()
    expect(document.activeElement).toBe(arrow)
    expect(arrow.getAttribute('aria-haspopup')).toBe('menu')
    expect(arrow.getAttribute('aria-expanded')).toBe('false')
    await user.keyboard('{Enter}')
    expect(arrow.getAttribute('aria-expanded')).toBe('true')
    const menu = screen.getByRole('menu', { name: 'More set and card actions' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['New set from card', 'New set from zip', 'Open card', 'Open MD-7’s card over USB'])
    // The browser's popover focuses the first item on open; jsdom has no popover.
    within(menu).getAllByRole('menuitem')[0]!.focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(arrow)
  })

  it('keeps New set from zip in the menu while a zip comes in, saying why it waits', async () => {
    const device = await twoSets()
    // The import waits on this until the test lets it go.
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await renderSets(device)
    const user = userEvent.setup()
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const file = new File([new Uint8Array(4)], 'slow.zip')
    vi.spyOn(file, 'arrayBuffer').mockImplementation(async () => {
      await held
      return new ArrayBuffer(4)
    })
    fireEvent.change(screen.getByLabelText('Zip file to import as a new set'), {
      target: { files: [file] },
    })
    await user.click(screen.getByRole('button', { name: 'More set and card actions' }))
    const fromZip = screen.getByRole('menuitem', { name: 'New set from zip' })
    expect(fromZip.getAttribute('aria-disabled')).toBe('true')
    const why = document.getElementById(fromZip.getAttribute('aria-describedby')!)
    expect(why?.textContent).toBe('A zip is being imported. Wait for it to finish.')
    const picks = pick.mock.calls.length
    await user.click(fromZip)
    expect(pick.mock.calls.length).toBe(picks)
    release()
    await screen.findByRole('alert')
  })

  it('says why a zip was refused', async () => {
    await renderSets(await twoSets())
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const zip = zipSync({ 'kick.wav': new Uint8Array(4) })
    fireEvent.change(screen.getByLabelText('Zip file to import as a new set'), {
      target: { files: [new File([zip.slice().buffer], 'samples.zip')] },
    })
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Couldn’t import the zip. The zip has no load_info.json, so it isn’t a set.',
    )
    expect(screen.queryByRole('radio', { name: 'samples' })).toBeNull()
  })

  it('restores an earlier version of the active set', async () => {
    const device = fakeDevice()
    const set = await setFromCard(device, typicalCard())
    // A second save, without slot 258, so the first is the version to restore.
    await device.sets.put({
      ...set,
      info: { ...set.info, slots: set.info.slots.filter((slot) => slot.slot !== 258) },
      updatedAt: SET_FIXTURE_TIME + 1,
    })
    await renderSets(device)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Actions for typical' }))
    await user.click(screen.getByRole('menuitem', { name: 'Versions…' }))
    const dialog = screen.getByRole('dialog', { name: 'Versions of typical' })
    // Only the close button: each version has its own Restore.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    const versions = within(dialog).getByRole('list', { name: 'Saved versions, newest first' })
    const items = within(versions).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]!).getByText('Current')).toBeTruthy()
    const restore = within(items[1]!).getByRole('button', { name: /^Restore the version from / })
    await user.click(restore)
    expect(await within(dialog).findByText(/^Restored the version from /)).toBeTruthy()
    await waitFor(async () =>
      expect((await device.sets.get(set.id))?.info.slots.some((slot) => slot.slot === 258)).toBe(
        true,
      ),
    )
  })

  it('starts a first visit with a set, and says what to do once it is deleted', async () => {
    window.history.replaceState(null, '', '/')
    const device = fakeDevice()
    render(
      <DeviceProvider device={device}>
        <App />
      </DeviceProvider>,
    )
    const user = userEvent.setup()
    expect(await screen.findByRole('radio', { name: 'My first set', checked: true })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set: My first set' })).toBeTruthy()
    expect(await device.sets.list()).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Actions for My first set' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Delete set' }))
    expect(await screen.findByText(/^No sets yet\. Make a new one/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Set: No set' })).toBeTruthy()
  })
})
