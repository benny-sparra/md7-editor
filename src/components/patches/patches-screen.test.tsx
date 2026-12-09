import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { typicalCard } from '@/test/fixtures/cards'

async function renderPatches({ withCard = true } = {}) {
  window.history.replaceState(null, '', '/patches')
  render(
    <DeviceProvider
      device={fakeDevice({
        seedSet: true,
        card: withCard ? new MemoryCardStore(typicalCard().files) : null,
      })}
    >
      <App />
    </DeviceProvider>,
  )
  // The screen loads lazily and renders every factory patch, which takes a while under full-suite load.
  return screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
}

const userTab = () => screen.getByRole('tab', { name: /^User/ })

/**
 * Waits for the User tab to count the card's 9 user patches. They are the active Set's slots, which
 * load only after the card opens and a Set is seeded from it: past `waitFor`'s 1 s default when the
 * full suite shares the CPU. The query stays inside the tab list because each retry of a
 * screen-wide role query walks the whole patch table, slowing the render it is waiting for.
 */
const userPatchesLoaded = (tabs: HTMLElement) =>
  within(tabs).findByRole('tab', { name: 'User9' }, { timeout: 10_000 })

// The waits above can each run to 10 s on a busy machine.
vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('PatchesScreen', () => {
  it('gives each factory patch a play button, disabled with the firmware reason', async () => {
    await renderPatches()
    const play = await screen.findByRole<HTMLButtonElement>('button', {
      name: 'Play Juno A11 Brass Set 1',
    })
    expect(play.disabled).toBe(true)
    const why = document.getElementById(play.getAttribute('aria-describedby') ?? '')
    expect(why?.textContent).toBe(
      'Playing a patch needs firmware that accepts notes and patch changes over MIDI.',
    )
  })

  it('lists the card’s user patches after the factory ones, as the MD-7 does', async () => {
    const tabs = await renderPatches()
    await userPatchesLoaded(tabs)
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['All267', 'Juno-106128', 'DX7128', 'Piano1', 'AMYboard1', 'User9'])
    const numbers = screen.getAllByRole('rowheader').map((cell) => cell.textContent)
    expect(numbers.slice(256, 260)).toEqual([
      expect.stringMatching(/^256/),
      expect.stringMatching(/^257/),
      expect.stringMatching(/^258/),
      expect.stringMatching(/^259/),
    ])
    const kick = screen.getByRole('row', { name: /KICK\.wav/ })
    expect(within(kick).getByText('User')).toBeTruthy()
    // Unlike a factory patch, a user patch plays in the browser.
    expect(
      within(kick).getByRole<HTMLButtonElement>('button', { name: 'Play KICK.wav' }).disabled,
    ).toBe(false)
  })

  it('shows only user patches on the User tab, and searches their file names', async () => {
    const tab = await userPatchesLoaded(await renderPatches())
    const user = userEvent.setup()
    await user.click(tab)
    const panel = await screen.findByRole('tabpanel', { name: /^User/ })
    expect(within(panel).getAllByRole('rowheader')).toHaveLength(9)

    // A search looks in every bank, so it goes back to All; the tabs count their matches.
    await user.type(screen.getByRole('searchbox', { name: 'Search patches' }), 'perc')
    expect(tab.getAttribute('aria-selected')).toBe('false')
    expect(tab.textContent).toBe('User3')
    await user.click(tab)
    const matches = screen.getByRole('tabpanel', { name: /^User/ })
    expect(within(matches).getAllByRole('rowheader')).toHaveLength(3)
    expect(within(matches).getByRole('status').textContent).toBe('3 patches')
  })

  it('searches every bank, counting the matches on each bank tab', async () => {
    await renderPatches({ withCard: false })
    const user = userEvent.setup()
    const banks = screen.getByRole('tablist', { name: 'Patch banks' })
    const dx7 = within(banks).getByRole('tab', { name: /^DX7/ })
    await user.click(dx7)
    const search = screen.getByRole('searchbox', { name: 'Search patches' })
    // It sits above the banks, outside the bank's own panel.
    expect(banks.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
    await user.type(search, 'brass')
    const all = within(banks).getByRole('tab', { name: /^All/ })
    expect(all.getAttribute('aria-selected')).toBe('true')
    const brass = FACTORY_PATCHES.filter((patch) => /brass/i.test(patch.name))
    const dx7Brass = brass.filter((patch) => patch.bank === 'dx7').length
    expect(all.textContent).toBe(`All${brass.length}`)
    expect(dx7.textContent).toBe(`DX7${dx7Brass}`)

    // Choosing a bank narrows the search to it, and typing on keeps the bank.
    await user.click(dx7)
    await user.type(search, ' 1')
    expect(dx7.getAttribute('aria-selected')).toBe('true')
  })

  it('opens the sample editor from a user patch, by its name or its menu', async () => {
    await userPatchesLoaded(await renderPatches())
    const user = userEvent.setup()
    const name = screen.getByRole('button', { name: 'KICK.wav: edit user patch 258' })
    expect(name.getAttribute('aria-expanded')).toBe('false')
    await user.click(name)
    expect(name.getAttribute('aria-expanded')).toBe('true')
    const editor = document.getElementById(name.getAttribute('aria-controls') ?? '')
    expect(within(editor!).getByRole('tab', { name: 'Trim and tune' })).toBeTruthy()
    expect(within(editor!).getByRole('tab', { name: 'Edit audio' })).toBeTruthy()
    await user.click(name)
    expect(name.getAttribute('aria-expanded')).toBe('false')

    await user.click(screen.getByRole('button', { name: 'Actions for SNARE.wav' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit sample…' }))
    expect(
      screen
        .getByRole('button', { name: 'SNARE.wav: edit user patch 259' })
        .getAttribute('aria-expanded'),
    ).toBe('true')
  })

  it('folds out a Juno patch’s settings from its name, panel by panel', async () => {
    await renderPatches()
    const user = userEvent.setup()
    const name = screen.getByRole('button', { name: 'Juno A11 Brass Set 1: settings and tags' })
    expect(name.getAttribute('aria-expanded')).toBe('false')
    name.focus()
    await user.keyboard('{Enter}')
    expect(name.getAttribute('aria-expanded')).toBe('true')
    const panel = screen.getByRole('region', { name: 'Settings of Juno A11 Brass Set 1' })
    expect(panel.closest('tr')?.id).toBe(name.getAttribute('aria-controls'))
    expect(
      within(panel)
        .getAllByRole('group')
        .map((group) => group.textContent?.slice(0, 3)),
    ).toEqual(['LFO', 'DCO', 'HPF', 'VCF', 'VCA', 'ENV', 'Cho'])
    const item = (group: string, label: string) =>
      within(within(panel).getByRole('group', { name: group }))
        .getAllByRole('listitem')
        .find((li) => li.textContent?.includes(label))?.textContent
    // Sliders read as label then value; switches as label then the selected position.
    expect(item('ENV', 'Attack')).toBe('Attack30 ms')
    expect(item('ENV', 'Decay')).toBe('Decay1.4 s')
    expect(item('DCO', 'Range')).toMatch(/Range16′$/)
    expect(item('Chorus', 'Chorus')).toMatch(/ChorusI$/)
    // Sliders are the site's rotaries, read only and saying why.
    const attack = within(within(panel).getByRole('group', { name: 'ENV' })).getByRole('slider', {
      name: 'Attack',
    })
    expect(attack.getAttribute('aria-valuetext')).toBe('30 ms')
    expect((attack as HTMLInputElement).disabled).toBe(true)
    expect(attack.getAttribute('aria-describedby')).toBe(
      within(panel).getByText(/Read only for now/).id,
    )

    await user.keyboard('{Enter}')
    expect(name.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('region', { name: /^Settings of/ })).toBeNull()

    // Framed like a slot's edit area: its close button shuts it and hands focus back to the name.
    await user.click(name)
    const close = screen.getByRole('button', { name: 'Close the details of Juno A11 Brass Set 1' })
    expect(close.closest('tr')?.id).toBe(name.getAttribute('aria-controls'))
    await user.click(close)
    expect(screen.queryByRole('region', { name: /^Settings of/ })).toBeNull()
    expect(document.activeElement).toBe(name)
  })

  it('shows a Juno patch’s settings from its menu, and only one at a time', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Juno A12 Brass Swell' }))
    await user.click(screen.getByRole('menuitem', { name: 'Show settings' }))
    expect(screen.getByRole('region', { name: 'Settings of Juno A12 Brass Swell' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Juno A13 Trumpet: settings and tags' }))
    expect(
      screen
        .getAllByRole('region', { name: /^Settings of/ })
        .map((r) => r.getAttribute('aria-label')),
    ).toEqual(['Settings of Juno A13 Trumpet'])
    await user.click(screen.getByRole('button', { name: 'Actions for Juno A13 Trumpet' }))
    await user.click(screen.getByRole('menuitem', { name: 'Hide settings' }))
    expect(screen.queryByRole('region', { name: /^Settings of/ })).toBeNull()
  })

  it('lays out a DX7 patch’s algorithm, LFO, pitch envelope and operators', async () => {
    await renderPatches()
    const user = userEvent.setup()
    const name = screen.getByRole('button', { name: 'DX7 BRASS 1: settings and tags' })
    name.focus()
    await user.keyboard('{Enter}')
    const panel = screen.getByRole('region', { name: 'Settings of DX7 BRASS 1' })
    expect(
      within(panel)
        .getAllByRole('group')
        .map((group) => group.textContent?.slice(0, 5)),
    ).toEqual(['Algor', 'LFOWa', 'Pitch', ...[1, 2, 3, 4, 5, 6].map(() => 'Opera'), 'Not p'])
    const knob = (group: HTMLElement, label: string) =>
      within(group).getByRole('slider', { name: label }).getAttribute('aria-valuetext')
    const lfo = within(panel).getByRole('group', { name: 'LFO' })
    expect(knob(lfo, 'Wave')).toBe('Sine')
    expect(knob(lfo, 'Speed')).toBe('37')
    expect(knob(within(panel).getByRole('group', { name: 'Algorithm' }), 'Feedback')).toBe('7')
    // The diagram says in words what it draws.
    expect(
      within(panel).getByRole('img', {
        name:
          'Algorithm 22. Operators 1, 3, 4 and 5 are heard. Operator 2 modulates 1. ' +
          'Operator 6 modulates 3, 4 and 5. Operator 6 feeds back into itself.',
      }),
    ).toBeTruthy()
    const operators = within(panel).getByRole('list', { name: 'Operators' })
    const first = within(operators).getByRole('group', { name: 'Operator 1' })
    expect(within(first).getByText('Carrier')).toBeTruthy()
    expect(within(first).getByText('0.50×')).toBeTruthy()
    expect(knob(first, 'Output')).toBe('98')
    expect(knob(first, 'Detune')).toBe('+7')
    expect(knob(first, 'Amp mod')).toBe('0')
    expect(within(first).getByText(/^Rates \d+, \d+, \d+, \d+; levels 99, 88, 96, 0$/)).toBeTruthy()
    expect(
      within(within(operators).getByRole('group', { name: 'Operator 2' })).getByText('Modulator'),
    ).toBeTruthy()

    // What the MD-7 leaves out waits behind its own disclosure.
    const unused = within(panel).getByText('Not played by the MD-7')
    expect(unused.closest('details')?.open).toBe(false)
    await user.click(unused)
    expect(
      within(panel).getByRole('table', { name: 'Operator settings the MD-7 doesn’t play' }),
    ).toBeTruthy()
  })

  it('tags a patch from the Tags tab of its details, as a slot’s Tags tab does', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('button', { name: 'Juno A11 Brass Set 1: settings and tags' }),
    )
    const details = screen.getByRole('region', { name: 'Details of Juno A11 Brass Set 1' })
    const tabs = within(details).getByRole('tablist', { name: 'Patch views' })
    const settings = within(tabs).getByRole('tab', { name: 'Settings' })
    expect(settings.getAttribute('aria-selected')).toBe('true')
    // One tab stop: the arrow keys move between the views.
    settings.focus()
    await user.keyboard('{ArrowRight}')
    const tagsTab = within(tabs).getByRole('tab', { name: 'Tags' })
    expect(document.activeElement).toBe(tagsTab)
    expect(within(details).queryByRole('region', { name: /^Settings of/ })).toBeNull()
    const panel = within(details).getByRole('tabpanel', { name: 'Tags' })
    expect(within(panel).getByText(/^Add tags like pad or brass/)).toBeTruthy()

    const field = within(panel).getByRole('combobox', { name: 'New tag' })
    await user.type(field, 'warm, horns{Enter}')
    expect(await within(panel).findByText('Tagged Juno A11 Brass Set 1 warm, horns.')).toBeTruthy()
    const chips = within(panel).getByRole('list', { name: 'Tags for Juno A11 Brass Set 1' })
    // The row hides its own chips meanwhile, so each tag has one button.
    expect(screen.getAllByRole('list', { name: 'Tags for Juno A11 Brass Set 1' })).toEqual([chips])
    expect(
      within(chips)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['warm', 'horns'])
    await user.click(
      within(chips).getByRole('button', { name: 'Take warm off Juno A11 Brass Set 1' }),
    )
    await waitFor(() =>
      expect(
        within(chips)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['horns']),
    )

    // Another patch's field suggests the tags already on patches.
    await user.click(screen.getByRole('button', { name: 'dpwe piano: tags' }))
    const piano = screen.getByRole('region', { name: 'Details of dpwe piano' })
    // No settings view, so only its Tags tab.
    expect(
      within(piano)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Tags'])
    await user.type(within(piano).getByRole('combobox', { name: 'New tag' }), 'ho')
    expect(
      within(within(piano).getByRole('listbox', { name: 'Tags on patches' }))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['horns1'])
  })

  it('has no settings view for the piano and AMYboard patches', async () => {
    await renderPatches()
    expect(screen.queryByRole('button', { name: 'dpwe piano: settings and tags' })).toBeNull()
    expect(screen.getByRole('button', { name: 'amyboard default: tags' })).toBeTruthy()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for dpwe piano' }))
    expect(screen.queryByRole('menuitem', { name: 'Show settings' })).toBeNull()
  })

  it('stars a user patch’s sample, the same star as on the Samples screen', async () => {
    await userPatchesLoaded(await renderPatches())
    const user = userEvent.setup()
    const star = screen.getByRole('button', { name: 'Favourite KICK.wav' })
    await user.click(star)
    await waitFor(() => expect(star.getAttribute('aria-pressed')).toBe('true'))
    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual([
      expect.stringMatching(/^258/),
    ])
  })

  it('asks for a set on the User tab when none is active', async () => {
    await renderPatches({ withCard: false })
    const user = userEvent.setup()
    // A first visit comes with a set, so there is none only once it's deleted.
    await user.click(screen.getByRole('link', { name: 'Home' }))
    await user.click(await screen.findByRole('button', { name: 'Actions for My MD-7' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Delete set' }))
    await screen.findByText(/^No sets yet\. Make a new one/)
    await user.click(screen.getByRole('link', { name: 'Patches' }))
    await screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
    expect(screen.getByText(/Choose a set to list your user patches/)).toBeTruthy()
    expect(userTab().textContent).toBe('User')
    await user.click(userTab())
    const panel = await screen.findByRole('tabpanel', { name: /^User/ })
    expect(within(panel).getByText(/^Choose or make a set to use this screen/)).toBeTruthy()
    expect(within(panel).getByRole('link', { name: 'Go to Home' })).toBeTruthy()
  })

  it('switches between the MD-7 patches and the DX7 libraries as one tab stop', async () => {
    await renderPatches({ withCard: false })
    const user = userEvent.setup()
    const views = screen.getByRole('tablist', { name: 'Patch views' })
    const [factory, library] = within(views).getAllByRole('tab')
    expect([factory.textContent, library.textContent]).toEqual(['MD-7 patches', 'DX7 libraries'])
    expect(factory.getAttribute('aria-selected')).toBe('true')
    expect(library.tabIndex).toBe(-1)
    expect(screen.getByRole('tabpanel', { name: 'MD-7 patches' })).toBeTruthy()

    factory.focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(library)
    expect(library.getAttribute('aria-selected')).toBe('true')
    const panel = screen.getByRole('tabpanel', { name: 'DX7 libraries' })
    expect(await within(panel).findByRole('table', { name: 'Voices' })).toBeTruthy()
    // The factory list keeps its route, hidden while the Library shows.
    expect(window.location.pathname).toBe('/patches')
    expect(screen.queryByRole('tablist', { name: 'Patch banks' })).toBeNull()

    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(factory)
    expect(screen.getByRole('tablist', { name: 'Patch banks' })).toBeTruthy()
    // The Library stays mounted, so its search survives the switch.
    const hidden = document.getElementById(library.getAttribute('aria-controls') ?? '')
    expect(hidden?.hidden).toBe(true)
    expect(within(hidden!).getByRole('table', { hidden: true })).toBeTruthy()
  })
})
