import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { changeLocale } from '@/i18n'
import { LANGUAGE_STORAGE_KEY } from '@/i18n/locale'

import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { KIT_EMPTY, MANIFEST_PATH, MANIFEST_TMP_PATH } from '@/lib/card/types'
import { DeviceProvider } from '@/lib/device/device-provider'
import { brokenCard, typicalCard } from '@/test/fixtures/cards'
import { emptySet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'
import { openSlot } from '@/test/open-slot'
import App from './App'
import '@/test/all-screens'

/** Waits for the lazily loaded screen to replace its loading status. */
async function screenLoaded() {
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull())
}

async function renderApp(device: FakeDevice, route = '') {
  window.history.replaceState(null, '', `/${route}`)
  const rendered = render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  await screenLoaded()
  return rendered
}

/** Waits for the emulator's demo card, which the app opens on load, and its Set to load. */
async function cardOpened() {
  await waitFor(() => {
    expect(screen.queryByText('Opening…')).toBeNull()
    expect(screen.queryByText(/^Choose or make a set to use this screen/)).toBeNull()
    expect(screen.queryByText(/Reading \d+ WAV/)).toBeNull()
    // The Samples and Kit screens wait for the card's Set, which the app imports on open.
    expect(screen.queryByText('Loading…')).toBeNull()
  })
}

/** Opens the active set's menu on Home. */
async function activeSetMenu(user: ReturnType<typeof userEvent.setup>) {
  const radio = await screen.findByRole('radio', { checked: true })
  const item = radio.closest('li')!
  await user.click(within(item).getByRole('button', { name: /^Actions for / }))
}

/** Goes to Home, applies the active set through the plan dialog and waits for it. */
async function applyToCard(user: ReturnType<typeof userEvent.setup>) {
  if (window.location.pathname !== '/') {
    await user.click(screen.getByRole('link', { name: 'Home' }))
  }
  await activeSetMenu(user)
  await user.click(await screen.findByRole('menuitem', { name: 'Apply to card' }))
  const dialog = await screen.findByRole('dialog', { name: /^Apply .+ to / }, { timeout: 5_000 })
  await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
  // Applying zips the backup first, which takes a while when the suite shares the CPU.
  const next = await screen.findByRole('dialog', { name: 'Next, on your MD-7' }, { timeout: 5_000 })
  expect(within(next).getByText(/^Applied .+ to the card\.$/)).toBeTruthy()
  await user.click(within(next).getByRole('button', { name: 'Close' }))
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
  it('opens the guide from the MD-7 Screen button, using the keyboard', async () => {
    await renderApp(fakeDevice())
    const user = userEvent.setup()
    const learn = screen.getByRole('button', { name: 'MD-7 Screen' })
    expect(learn.getAttribute('aria-pressed')).toBe('false')

    learn.focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('complementary', { name: 'MD-7 Screen' })
    expect(learn.getAttribute('aria-pressed')).toBe('true')

    await user.click(learn)
    expect(screen.queryByRole('complementary', { name: 'MD-7 Screen' })).toBeNull()
  })

  it('shows the virtual MD-7 toggle with the window closed, and no unsupported notice', async () => {
    await renderApp(fakeDevice())
    expect(screen.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeTruthy()
    const toggle = screen.getByRole('button', { name: 'Virtual MD-7' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('complementary', { name: 'Virtual MD-7' })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('leaves the page alone when it closes before the starter set is made', async () => {
    const device = fakeDevice()
    const add = device.library.add.bind(device.library)
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const adding = vi.spyOn(device.library, 'add').mockImplementation(async (sample) => {
      await held
      return add(sample)
    })
    const { unmount } = await renderApp(device)
    await waitFor(() => expect(adding).toHaveBeenCalled())
    unmount()

    // As when a test file ends. React throws at an update once the page has gone, which nothing
    // catches, so Vitest fails the run.
    vi.stubGlobal('window', undefined)
    try {
      release()
      // Nine sounds are synthesised, one after another.
      await vi.waitFor(() => expect(adding).toHaveBeenCalledTimes(9), 5_000)
      await new Promise((resolve) => setTimeout(resolve))
    } finally {
      vi.unstubAllGlobals()
    }
    expect(await device.sets.list()).toEqual([])
  })

  it('loads each screen when it is first visited', async () => {
    window.history.replaceState(null, '', '/patches')
    render(
      <DeviceProvider device={fakeDevice()}>
        <App />
      </DeviceProvider>,
    )
    expect(screen.getByRole('status').textContent).toBe('Loading…')
    // The first visit imports the screen cold, which can outlast the default wait on CI.
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Synth' }, { timeout: 5000 }),
    ).toBeTruthy()
    expect(screen.queryByText('Loading…')).toBeNull()
  })

  it('moves old #patches links to /patches and switches screens from the nav', async () => {
    window.history.replaceState(null, '', '/?emulator=1#patches')
    render(
      <DeviceProvider device={fakeDevice()}>
        <App />
      </DeviceProvider>,
    )
    expect(await screen.findByRole('heading', { level: 2, name: 'Synth' })).toBeTruthy()
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      '/patches?emulator=1',
    )
    await userEvent.setup().click(screen.getByRole('link', { name: 'Pads' }))
    await waitFor(() => expect(window.location.pathname).toBe('/kit'))
    expect(window.location.search).toBe('?emulator=1')
  })

  it('goes back to Home from the name in the header', async () => {
    window.history.replaceState(null, '', '/kit?emulator=1')
    render(
      <DeviceProvider device={fakeDevice()}>
        <App />
      </DeviceProvider>,
    )
    const home = screen.getByRole('link', { name: 'MD-7 Editor' })
    expect(home.getAttribute('href')).toBe('/')
    home.focus()
    await userEvent.setup().keyboard('{Enter}')
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(window.location.search).toBe('?emulator=1')
    // Home's knob in the screen index turns, as it does when its own link is clicked.
    const knob = screen.getByRole('link', { name: 'Home' }).querySelector('svg')
    expect(knob?.getAttribute('class')).toContain('motion-safe:animate-knob-spin')
  })

  it('switches to American English from the editor settings and remembers the choice', async () => {
    onTestFinished(async () => {
      await changeLocale('en-GB')
      localStorage.removeItem(LANGUAGE_STORAGE_KEY)
    })
    const user = userEvent.setup()
    await renderApp(fakeDevice(), 'patches')
    // The first visit imports the screen cold, which can outlast the default wait on CI.
    expect(
      await screen.findByRole('switch', { name: 'Favourites only' }, { timeout: 5000 }),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Editor settings' }))
    const settings = screen.getByRole('dialog', { name: 'Settings' })
    const language = within(settings).getByRole('combobox', { name: 'Language' })
    expect(language).toHaveProperty('disabled', false)
    await user.selectOptions(language, 'English (US)')

    // Spellings change; every other string reads from British English.
    expect(await screen.findByRole('switch', { name: 'Favorites only' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Synth' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('en-US')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en-US')
  })

  it('explains when the browser has no directory picker', async () => {
    const device = { ...fakeDevice(), cardSupport: { picker: false, opfs: true, move: false } }
    await renderApp(device as FakeDevice)
    expect(screen.getByRole('alert').textContent).toMatch(/Use Chrome or Edge/)
    await userEvent.setup().click(screen.getByRole('button', { name: 'More set and card actions' }))
    const open = screen.getByRole('menuitem', { name: 'New set from card' })
    expect(open.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(open.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Use Chrome or Edge to edit a card',
    )
  })
})

describe('Card screen', () => {
  it('groups the issues of a broken card and fixes some of them', async () => {
    const store = new MemoryCardStore(brokenCard().files)
    const user = userEvent.setup()
    await renderApp(fakeDevice({ seedSet: true, card: store }))
    await cardOpened()

    const checks = screen.getByRole('region', { name: 'Card checks' })
    const errors = within(checks).getByRole('group', { name: /Errors: won’t work/ })
    expect(within(errors).getByText('The file missing/GONE.wav isn’t on the card.')).toBeTruthy()
    expect(within(checks).getByRole('group', { name: /Warnings/ })).toBeTruthy()
    expect(within(checks).getByRole('group', { name: /Notices: good to know/ })).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Remove the leftover file' }))
    await waitFor(async () => expect(await store.exists(MANIFEST_TMP_PATH)).toBe(false))

    // The card's list offers only the card's own fix; the Set's checks fix the Set.
    expect(within(checks).queryByRole('button', { name: 'Clear slot 259' })).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Home' }))
    await user.click(await screen.findByRole('button', { name: /problems to look at$/ }))
    await user.click(await screen.findByRole('button', { name: 'Clear slot 259' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Clear slot 259' })).toBeNull())

    // The card's issue goes once the Set is applied to it.
    await applyToCard(user)
    expect(screen.queryByText('The file missing/GONE.wav isn’t on the card.')).toBeNull()
    const saved = JSON.parse(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
    expect(saved.slots.map((record: { slot: number }) => record.slot)).not.toContain(259)
  })

  it('backs the card up before the first apply and lists the kept manifest', async () => {
    const user = userEvent.setup()
    const device = fakeDevice({
      seedSet: true,
      card: new MemoryCardStore(brokenCard().files, { label: 'SD' }),
    })
    await renderApp(device)
    await cardOpened()
    expect(screen.queryByText('Kept manifests')).toBeNull()

    await user.click(screen.getByRole('link', { name: 'Home' }))
    await user.click(await screen.findByRole('button', { name: /problems to look at$/ }))
    await user.click(await screen.findByRole('button', { name: 'Clear slot 259' }))
    await applyToCard(user)

    expect(device.downloads.map((download) => download.fileName)).toEqual([
      expect.stringMatching(/^SD-backup-.+\.zip$/),
    ])
    expect(screen.getByText(/the card was backed up to SD-backup-/)).toBeTruthy()
    // The backups live in the editor settings.
    await user.click(screen.getByRole('button', { name: 'Editor settings' }))
    const settings = screen.getByRole('dialog', { name: 'Settings' })
    // The list follows the snapshot store, so the kept manifest shows without a manual refresh.
    expect(await within(settings).findByText('Kept manifests')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Restore' })).toBeTruthy()

    await user.click(within(settings).getByRole('button', { name: 'Download zip' }))
    await waitFor(() => expect(device.downloads).toHaveLength(2))
  })

  it('puts Apply to card in the active set’s menu, and imports a card from the header', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    await device.sets.put(emptySet())
    const user = userEvent.setup()
    await renderApp(device)
    await activeSetMenu(user)
    const menu = screen.getByRole('menu', { name: 'Actions for Empty' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Apply to card', 'Versions…', 'Rename', 'Duplicate', 'Export (.zip)', 'Delete'])
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'More set and card actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'New set from card' }))
    const dialog = screen.getByRole('dialog', { name: 'New set from card' })
    await user.click(within(dialog).getByRole('button', { name: 'Choose card…' }))
    expect(await screen.findByText(/^Imported the card as a new set\./)).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Set: / }).getAttribute('aria-label')).not.toBe(
      'Set: Empty',
    )
    expect(await device.sets.list()).toHaveLength(2)
  })

  it('says how to get the card ready, then can keep its sounds instead of replacing them', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet())
    const user = userEvent.setup()
    await renderApp(device)
    // Plugged in after the app opened, so no card is open yet.
    device.card = new MemoryCardStore(typicalCard().files)
    await activeSetMenu(user)
    await user.click(screen.getByRole('menuitem', { name: 'Apply to card' }))
    const insert = screen.getByRole('dialog', { name: 'Get your SD card ready' })
    const choose = within(insert).getByRole('button', { name: 'Choose card…' })
    expect(document.activeElement).toBe(choose)
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: /^Apply .+ to / }, { timeout: 5_000 })
    await user.click(
      within(dialog).getByRole('button', { name: 'Import this card as a set instead' }),
    )
    expect(await screen.findByText(/^Imported the card as a new set\./)).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: /^Apply .+ to / })).toBeNull()
    expect(await device.sets.list()).toHaveLength(2)
  })

  it('warns that the pads are empty, fills them, then says what to do on the MD-7', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    const [seeded] = await device.sets.list()
    const kit = seeded.info.kit.map(() => KIT_EMPTY)
    await device.sets.put({ ...seeded, info: { ...seeded.info, kit } })
    const user = userEvent.setup()
    await renderApp(device)
    const button = await screen.findByRole('button', { name: 'Apply to card' })
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
    await user.click(button)
    const dialog = await screen.findByRole('dialog', { name: /^Apply .+ to / }, { timeout: 5_000 })
    await user.click(within(dialog).getByRole('button', { name: 'Put my samples on the pads' }))
    expect(await within(dialog).findByText(/^Put \d+ samples on the pads\.$/)).toBeTruthy()
    const apply = within(dialog).getByRole('button', { name: 'Apply' })
    await waitFor(() => expect(apply.hasAttribute('disabled')).toBe(false))
    await user.click(apply)
    const next = await screen.findByRole(
      'dialog',
      { name: 'Next, on your MD-7' },
      { timeout: 5_000 },
    )
    expect(within(next).getAllByRole('listitem')).toHaveLength(4)
    const [saved] = await device.sets.list()
    expect(saved.info.kit[0]).toBe(saved.info.slots[0].slot)
  })

  it('adds an unused mic take to the Library, which can then remove it as unused', async () => {
    const files = [
      ...typicalCard().files,
      ['MIC_TAKE_07.WAV', md7Wav(4800)] as [string, Uint8Array],
    ]
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(files) })
    const user = userEvent.setup()
    await renderApp(device)
    await cardOpened()
    const takes = await screen.findByRole('region', { name: 'Unused mic takes' })
    const add = within(takes).getByRole('button', { name: 'Add to Library' })
    expect(document.getElementById(add.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'MIC_TAKE_07.WAV',
    )
    await user.click(add)
    expect(await within(takes).findByText('In the Library')).toBeTruthy()
    await waitFor(async () =>
      expect((await device.library.list()).map((sample) => sample.name)).toContain('MIC_TAKE_07'),
    )

    await user.click(screen.getByRole('link', { name: 'Samples' }))
    await user.click(await screen.findByRole('tab', { name: /^Library/ }))
    const take = await screen.findByRole('radio', { name: /^MIC_TAKE_07/ })
    expect(take.closest('label')?.textContent).toMatch(/Not used in any set/)
    // The card's own samples are in the imported Set.
    expect(screen.getByRole('radio', { name: /^KICK/ }).closest('label')?.textContent).toMatch(
      /Used in 1 set$/,
    )
    await user.click(screen.getByRole('button', { name: 'Library actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove unused samples…' }))
    const confirm = await screen.findByRole('dialog', { name: 'Remove unused samples?' })
    expect(confirm.textContent).toMatch(/MIC_TAKE_07/)
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }))
    expect(await screen.findByText('Removed 1 unused sample.')).toBeTruthy()
    expect((await device.library.list()).map((sample) => sample.name)).not.toContain('MIC_TAKE_07')
  })

  it('shows no card checks or problem count on a good card', async () => {
    await renderApp(fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) }))
    await cardOpened()
    expect(screen.queryByRole('region', { name: 'Card checks' })).toBeNull()
    expect(screen.queryByText(/problems? to look at/)).toBeNull()
  })
})

describe('Kit screen', () => {
  it('lays out 13 pads, moves with arrow keys and clears with Delete', async () => {
    const store = new MemoryCardStore(typicalCard().files)
    const user = userEvent.setup()
    await renderApp(fakeDevice({ seedSet: true, card: store }), 'kit')
    await cardOpened()

    const pads = within(screen.getByRole('toolbar', { name: 'Pads' }))
      .getAllByRole('button')
      .filter((button) => button.dataset.key !== undefined)
    expect(pads).toHaveLength(13)
    expect(pads[0].getAttribute('aria-label')).toBe('C4: KICK.wav')

    pads[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(pads[1])
    await user.keyboard('{Delete}')
    expect(pads[1].getAttribute('aria-label')).toBe('C♯4: Empty')

    await applyToCard(user)
    const saved = JSON.parse(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
    expect(saved.kit[1]).toBe(KIT_EMPTY)
  })

  it('lights the pad the MD-7 plays', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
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
    await renderApp(fakeDevice({ seedSet: true, card: store }), 'samples')
    await user.click(await screen.findByRole('radio', { name: /, slot 258$/ }, { timeout: 10_000 }))
    await user.click(screen.getByRole('button', { name: 'Remove from set…' }))
    const confirm = screen.getByRole('dialog', { name: 'Clear slot 258?' })
    expect(document.activeElement).toBe(within(confirm).getByRole('button', { name: 'Close' }))
    await user.click(within(confirm).getByRole('button', { name: 'Clear slot' }))
    await applyToCard(user)
    const saved = JSON.parse(new TextDecoder().decode(await store.read(MANIFEST_PATH)))
    expect(saved.kit[0]).toBe(KIT_EMPTY)
    expect(saved.kit[12]).toBe(KIT_EMPTY)
  })

  it('shows end = 0 as end of file and edits the trim from the keyboard', async () => {
    const user = userEvent.setup()
    await renderApp(
      fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) }),
      'samples',
    )
    await cardOpened()
    await openSlot(user, 258)
    const end = screen.getByRole('slider', { name: 'Trim end' })
    expect(end.getAttribute('aria-valuetext')).toBe('End of file')
    const start = screen.getByRole('slider', { name: 'Trim start' })
    start.focus()
    await user.keyboard('{ArrowRight}')
    expect(Number(start.getAttribute('aria-valuenow'))).toBeGreaterThan(0)
    // Applying would rewrite the manifest with the new trim.
    await user.click(screen.getByRole('link', { name: 'Home' }))
    await activeSetMenu(user)
    await user.click(screen.getByRole('menuitem', { name: 'Apply to card' }))
    const dialog = await screen.findByRole('dialog', { name: /^Apply .+ to / })
    expect(within(dialog).getByText('The manifest on the card is rewritten.')).toBeTruthy()
  })
})

describe('Patches screen', () => {
  it('lists 258 patches, finds piano and keeps favourites', async () => {
    const device = fakeDevice()
    const user = userEvent.setup()
    const { unmount } = await renderApp(device, 'patches')
    expect(await screen.findByText('258 patches')).toBeTruthy()
    await user.type(screen.getByRole('searchbox', { name: 'Search patches and tags' }), 'piano')
    const list = screen.getByRole('list', { name: 'Patches' })
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(1)
    const first = within(list).getAllByRole('button', { name: /^Favourite / })[0]
    await user.click(first)
    await waitFor(() => expect(first.getAttribute('aria-pressed')).toBe('true'))
    unmount()

    await renderApp(device, 'patches')
    await user.click(await screen.findByRole('switch', { name: 'Favourites only' }))
    await waitFor(() => expect(screen.getByText('1 patch')).toBeTruthy())
  })

  it('shows one bank per tab, moved with the arrow keys', async () => {
    const user = userEvent.setup()
    await renderApp(fakeDevice(), 'patches')
    const all = await screen.findByRole('tab', { name: /^All/ })
    expect(all.getAttribute('aria-selected')).toBe('true')
    all.focus()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('tab', { name: /^Juno-106/ }).getAttribute('aria-selected')).toBe(
      'true',
    )
    expect(screen.getByText('128 patches')).toBeTruthy()
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: /^User/ })).toBe(document.activeElement)
    await user.keyboard('{ArrowUp}')
    expect(screen.getByRole('tab', { name: /^AMYboard/ })).toBe(document.activeElement)
    expect(screen.getByText('1 patch')).toBeTruthy()
  })

  it('adds tags and finds the patch by them', async () => {
    const user = userEvent.setup()
    await renderApp(fakeDevice(), 'patches')
    const add = await screen.findByRole('button', { name: /^Tag / })
    const patch = add.getAttribute('aria-label')!.replace(/^Tag /, '')
    const name = `Tags for ${patch}`
    await user.click(add)
    // The same tag picker as a sample's, in a dialog, its New tag field focused.
    const dialog = screen.getByRole('dialog', { name })
    const field = within(dialog).getByRole('textbox', { name: 'New tag' })
    expect(document.activeElement).toBe(field)
    await user.type(field, 'big pad, intro{Enter}')
    expect(await within(dialog).findByText(`Tagged ${patch} big pad, intro.`)).toBeTruthy()
    // The tags now on the patch are ticked; another patch's would be suggested unticked.
    const ticked = within(dialog).getByRole('checkbox', { name: 'intro' }) as HTMLInputElement
    expect(ticked.checked).toBe(true)
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull())
    const tags = await screen.findByRole('list', { name })
    expect(
      within(tags)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['big pad', 'intro'])
    await user.type(screen.getByRole('searchbox', { name: 'Search patches and tags' }), 'intro')
    expect(screen.getByText('1 patch')).toBeTruthy()

    // Each chip has a button to take the tag off; the buttons are one tab stop, moved by arrows.
    const takeOff = (tag: string) =>
      within(tags).getByRole('button', { name: `Take ${tag} off ${patch}` })
    expect(takeOff('big pad').tabIndex).toBe(0)
    expect(takeOff('intro').tabIndex).toBe(-1)
    takeOff('big pad').focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(takeOff('intro'))
    await user.keyboard('{Home}')
    await user.keyboard('{Enter}')
    // Focus moves to the tag that took its place.
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name }))
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['intro']),
    )
    await waitFor(() => expect(document.activeElement).toBe(takeOff('intro')))
    await user.click(takeOff('intro'))
    await waitFor(() => expect(screen.queryByRole('list', { name })).toBeNull())
  })
})

describe('Firmware-gated screens', () => {
  it.each(['effects'])(
    'disables every %s control and says it waits for firmware',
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
      // No released firmware has these, so the note doesn't send anyone to update.
      expect(within(screen.getByRole('note')).queryByRole('link')).toBeNull()
    },
  )
})

describe('MD-7 link', () => {
  it('lights keys the virtual MD-7 plays and logs them', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    // Old /monitor links land on the Kit screen.
    await renderApp(device, 'monitor')
    await waitFor(() => expect(window.location.pathname).toBe('/kit'))
    const user = userEvent.setup()
    await cardOpened()
    await waitFor(() => expect(screen.getByText('MD-7 connected')).toBeTruthy())
    await user.click(screen.getByRole('button', { name: 'Virtual MD-7' }))
    const key = screen.getByRole('button', { name: 'Virtual MD-7 key E4' })
    await user.pointer({ keys: '[MouseLeft>]', target: key })
    expect(screen.getByRole('button', { name: /^E4:/ }).className).toContain('key-cap-lit')
    await user.pointer({ keys: '[/MouseLeft]', target: key })
    expect(screen.getByRole('button', { name: /^E4:/ }).className).not.toContain('key-cap-lit')

    // The link's details live in the editor settings.
    await user.click(screen.getByRole('button', { name: 'Editor settings' }))
    const settings = screen.getByRole('dialog', { name: 'Settings' })
    expect(within(settings).getByText(/Connected: listening/)).toBeTruthy()
    expect(within(settings).getByRole('region', { name: 'Local storage' })).toBeTruthy()
    await user.click(within(settings).getByRole('button', { name: 'Close' }))

    // The log opens from the footer.
    await user.click(screen.getByRole('button', { name: /^MIDI log/ }))
    const log = screen.getByRole('dialog', { name: 'MIDI message log' })
    expect(within(log).getByText('Note on E4, velocity 100')).toBeTruthy()
    expect(within(log).getByText('Note off E4')).toBeTruthy()
  })

  it('opens the virtual MD-7 window from the header and closes it again', async () => {
    await renderApp(fakeDevice(), 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Virtual MD-7' }))
    expect(screen.getByRole('complementary', { name: 'Virtual MD-7' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Close the virtual MD-7' }))
    expect(screen.queryByRole('complementary', { name: 'Virtual MD-7' })).toBeNull()
    const toggle = screen.getByRole('button', { name: 'Virtual MD-7' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    await user.click(toggle)
    expect(screen.getByRole('complementary', { name: 'Virtual MD-7' })).toBeTruthy()
  })
})

describe('MIDI traffic', () => {
  it('commits nothing for SysEx or clock, and the log still has them', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    const commits = vi.fn()
    window.history.replaceState(null, '', '/kit')
    render(
      <Profiler id="app" onRender={commits}>
        <DeviceProvider device={device}>
          <App />
        </DeviceProvider>
      </Profiler>,
    )
    await screenLoaded()
    await cardOpened()
    await waitFor(() => expect(screen.getByText('MD-7 connected')).toBeTruthy())
    const user = userEvent.setup()
    // One act each, as each arrives in its own browser task.
    const send = (count: number, ...bytes: number[]) => {
      for (let i = 0; i < count; i++) act(() => device.md7.emit(...bytes))
    }

    commits.mockClear()
    send(100, 0xf0, 0x7d, 0x01, 0xf7)
    send(10, 0xf8)
    expect(commits).not.toHaveBeenCalled()

    // What arrived while the log was closed is there on opening.
    await user.click(screen.getByRole('button', { name: /^MIDI log/ }))
    const log = screen.getByRole('dialog', { name: 'MIDI message log' })
    expect(within(log).getByText('110 messages')).toBeTruthy()
    expect(within(log).getAllByText('F0 7D 01 F7').length).toBeGreaterThan(0)

    // And the open log follows.
    send(1, 0xf0, 0x7d, 0x02, 0xf7)
    expect(within(log).getByText('F0 7D 02 F7')).toBeTruthy()
    expect(within(log).getByText('111 messages')).toBeTruthy()
    await user.click(within(log).getByRole('button', { name: 'Close' }))

    act(() => device.md7.press(64))
    expect(screen.getByRole('button', { name: /^E4:/ }).className).toContain('key-cap-lit')
    act(() => device.md7.release(64))
    expect(screen.getByRole('button', { name: /^E4:/ }).className).not.toContain('key-cap-lit')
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
