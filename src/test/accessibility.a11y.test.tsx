import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { zipSync } from 'fflate'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { deviceWithSetOnUnit, editOnUnit } from './device-drift'
import { DeviceProvider } from '@/lib/device/device-provider'
import { offline } from '@/lib/offline/app-worker'
import { databaseOutdated } from '@/lib/workspace/db'
import { RecordError } from '@/lib/record/inputs'
import { fakeBrowserInputs } from '@/lib/record/test/fake-browser-inputs'
import { WorkspaceError } from '@/lib/workspace/errors'
import { BackupError } from '@/lib/workspace/backup-errors'
import { demoTree, drumLooperTree, midiTree, settingsTree } from '@/lib/screen/demo'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { dx7FactoryVoice, dx7ToHex } from '@/lib/patches/dx7'
import { junoFactoryPatch, junoToHex } from '@/lib/patches/juno'
import { expectNoAxeViolations } from '@/test/accessibility'
import { openDetails } from '@/test/open-patch'
import { readWavInfo } from '@/lib/wav/read'
import { serialiseSetFile } from '@/lib/sets/card-sets'
import { brokenCard, typicalCard } from '@/test/fixtures/cards'
import { KIT_EMPTY } from '@/lib/card/types'
import { emptySet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'
import { openSlot } from './open-slot'
import { controlTime, giveUpOnMd7, skipTime } from './skip-time'
import './all-screens'

/*
 * axe over representative rendered states of every screen and the shell's windows. Colour is
 * checked from the tokens in colour-contrast.test.ts, since jsdom has no layout.
 */

async function renderApp(device: FakeDevice, route: string) {
  window.history.replaceState(null, '', route === 'home' ? '/' : `/${route}`)
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  await waitFor(
    () => {
      // With a card, the fake device seeds a Set from it; until then Set screens ask for one.
      const waits = [/^Loading…$/, /^Opening…$/, /Reading \d+ WAV/]
      if (device.card) waits.push(/^Choose or make a set to use this screen/)
      for (const busy of waits) {
        if (screen.queryByText(busy)) throw new Error('still loading')
      }
    },
    // A screen's code and its card load on first use, which can pass the default second on CI.
    { timeout: 5000 },
  )
}

/**
 * Searches the Patches list down to a few rows, so a test that runs axe more than once isn't
 * walking all 258 each time. The full list has its own test.
 */
async function showOnly(query: string) {
  const search = await screen.findByRole('searchbox', { name: 'Search patches and tags' })
  fireEvent.change(search, { target: { value: query } })
}

const withCard = (files = typicalCard().files) =>
  fakeDevice({ seedSet: true, card: new MemoryCardStore(files) })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

// Each test renders the whole app and imports its card as a Set before axe runs, which can take
// several seconds when the full suite shares the CPU.
vi.setConfig({ testTimeout: 15_000 })

describe('accessibility', () => {
  it.each(['home', 'samples', 'kit', 'patches', 'sound', 'effects', 'settings'])(
    'has no axe violations on the %s screen with a card open',
    async (route) => {
      await renderApp(withCard(), route)
      if (route === 'sound') {
        await screen.findByRole('complementary', { name: 'Sound design' }, { timeout: 10_000 })
      }
      await expectNoAxeViolations()
    },
  )

  it('has no axe violations on the Sound design window without MIDI', async () => {
    await renderApp({ ...withCard(), kind: 'real' }, 'sound')
    const opened = await screen.findByRole(
      'complementary',
      { name: 'Sound design' },
      { timeout: 10_000 },
    )
    within(opened).getByText('MIDI not connected')
    // Why the controls are disabled is still their description.
    const reason = await within(opened).findByText('Connect MIDI to read and change these.')
    expect(within(opened).getByLabelText('Filter cutoff').getAttribute('aria-describedby')).toBe(
      reason.closest('[id]')?.id,
    )
    expect(within(opened).queryByRole('button', { name: 'Connect MIDI' })).toBeNull()
    await expectNoAxeViolations()
  })

  it.each(['sound', 'settings'])(
    'has no axe violations on the %s screen reading the MD-7, and after it keeps a value',
    async (route) => {
      const device = fakeDevice()
      const unit = giveCard(device.md7, { capabilities: 7 })
      unit.refusesParam = () => true
      await renderApp(device, route)
      const name = route === 'sound' ? 'Filter cutoff' : 'Dual output'
      const control = await screen.findByLabelText(name)
      await waitFor(() => expect(control).toHaveProperty('disabled', false))
      await expectNoAxeViolations()
      if (route === 'sound') {
        await userEvent.setup().click(await screen.findByRole('radio', { name: '+1' }))
      } else await userEvent.setup().click(control)
      await screen.findByText(/The MD-7 kept/)
      await expectNoAxeViolations()
    },
  )

  it('has no axe violations warning that the MD-7’s firmware is too old', async () => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { capabilities: 3 })
    controlTime()
    await renderApp(device, 'home')
    await waitFor(() => expect(unit.requests).not.toHaveLength(0))
    // It asks three times, four seconds apart, before it says so.
    await skipTime(8500)
    screen.getByText(/firmware is too old/)
    await expectNoAxeViolations()
  })

  it('has no axe violations asking before USB audio is turned on', async () => {
    const device = fakeDevice()
    giveCard(device.md7, { capabilities: 7 })
    await renderApp(device, 'settings')
    const lamp = await screen.findByLabelText('USB audio')
    await waitFor(() => expect(lamp).toHaveProperty('disabled', false))
    await userEvent.setup().click(lamp)
    await screen.findByRole('dialog', { name: 'Turn USB audio on?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the card screen listing a broken card’s issues', async () => {
    await renderApp(withCard(brokenCard().files), 'home')
    await screen.findAllByRole('group', { name: /Errors: won’t work/ })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the import tray with processing options', async () => {
    await renderApp(withCard(), 'samples')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Import…' }))
    screen.getByRole('dialog', { name: 'Import samples' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the import tray with tags and a file already in the Library', async () => {
    await renderApp(withCard(), 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import…' }))
    await user.type(screen.getByRole('textbox', { name: 'Tag every file in this import' }), 'drums')
    const wav = () => new File([md7Wav(4800).slice()], 'Kick.wav', { type: 'audio/wav' })
    await user.upload(screen.getByLabelText('Choose files or zips'), wav())
    await screen.findByText('Ready as-is')
    await user.upload(screen.getByLabelText('Choose files or zips'), wav())
    await screen.findByText('Already in Library')
    await expectNoAxeViolations()
  })

  it('has no axe violations on the import tray after copying tracks for the Turntable', async () => {
    await renderApp(withCard(), 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Import…' }))
    const wav = new File([md7Wav(4800).slice()], 'Groove.wav', { type: 'audio/wav' })
    await user.upload(screen.getByLabelText('Choose files or zips'), wav)
    await screen.findByText('Ready as-is')
    // The card opens alongside the import; until it has, the tray offers to open it instead.
    await user.click(
      await screen.findByRole(
        'button',
        { name: 'Copy 1 to the card for the Turntable' },
        { timeout: 10_000 },
      ),
    )
    await screen.findByText(/Copied 1 track to the top folder of the card/)
    await expectNoAxeViolations()
  })

  it('has no axe violations on the library with samples ticked, asking before it removes them', async () => {
    const device = withCard()
    for (const [index, name] of ['Kick', 'Snare'].entries()) {
      const bytes = md7Wav(4800 + index)
      const info = readWavInfo(bytes)
      if (info.status !== 'ok') throw new Error('bad fixture')
      await device.library.add({
        name,
        fileName: `${name}.wav`,
        original: bytes,
        originalInfo: info.info,
        md7: bytes,
        md7Info: info.info,
        tags: ['808'],
      })
    }
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    await user.click(await screen.findByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    await screen.findByRole('group', { name: 'Filter by tag' })
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Tags for the 2 ticked samples' }))
    await screen.findByRole('dialog', { name: 'Tags for the 2 ticked samples' })
    await expectNoAxeViolations()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Remove…' }))
    await screen.findByRole('dialog', { name: 'Remove 2 samples?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations filtering by tag chips and in the tag manager', async () => {
    const device = withCard()
    for (const [index, [name, tags]] of [
      ['Kick', ['808', 'kick']],
      ['Snare', ['TR-808', 'loop']],
      ['Hat', ['tr808']],
    ].entries()) {
      const bytes = md7Wav(4800 + index)
      const info = readWavInfo(bytes)
      if (info.status !== 'ok') throw new Error('bad fixture')
      await device.library.add({
        name: name as string,
        fileName: `${name as string}.wav`,
        original: bytes,
        originalInfo: info.info,
        md7: bytes,
        md7Info: info.info,
        tags: tags as string[],
      })
    }
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    const chips = await screen.findByRole('group', { name: 'Filter by tag' })
    // One chip required, one excluded.
    await user.click(within(chips).getByRole('button', { name: /^808,/ }))
    await user.click(within(chips).getByRole('button', { name: 'Exclude loop' }))
    // Counts follow the other filters, so loop and the other 808 spellings are dimmed at 0.
    await within(chips).findByRole('button', { name: 'loop, 0 samples, excluded' })
    within(chips).getByRole('button', { name: 'tr808, 0 samples, not filtering' })
    // The picked sample's tags as chips with remove buttons, and the bar for ticked samples.
    await user.click(screen.getByRole('button', { name: 'Clear tag filters' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    await screen.findByRole('toolbar', { name: 'Actions for the 2 ticked samples' })
    await user.click(screen.getByRole('radio', { name: 'Kick' }))
    await screen.findByRole('heading', { level: 2, name: 'Kick' })
    await expectNoAxeViolations()

    await user.click(screen.getByRole('button', { name: 'Library actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Manage tags…' }))
    const manager = screen.getByRole('dialog', { name: 'Tags' })
    within(manager).getByRole('region', { name: 'Likely duplicates' })
    await expectNoAxeViolations()
    await user.click(within(manager).getByRole('button', { name: 'Delete 808…' }))
    await screen.findByRole('dialog', { name: 'Delete 808?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations with a slot chosen and the Import dialog open', async () => {
    await renderApp(withCard(), 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /, slot 259$/ }, { timeout: 10_000 }))
    await user.click(screen.getByRole('button', { name: 'Import…' }))
    screen.getByRole('dialog', { name: 'Import samples' })
    await expectNoAxeViolations()
  })

  it('has no axe violations asking for the microphone, recording, clipping and asking before a take is lost', async () => {
    const inputs = fakeBrowserInputs()
    inputs.state = 'prompt'
    await renderApp(fakeDevice(), 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Record…' }, { timeout: 10_000 }))
    await screen.findByText(/^Your browser asks before a page can listen/)
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Turn on input' }))
    await user.click(await screen.findByRole('button', { name: 'Record' }))
    act(() => inputs.hear(1, 1))
    screen.getByText(/^This take has clipped/)
    await expectNoAxeViolations()
    const dialog = screen.getByRole('dialog', { name: 'Record a sample' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Discard this take?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations when a take can’t be recorded or saved', async () => {
    const inputs = fakeBrowserInputs()
    inputs.failWith = new RecordError('no-input')
    const device = fakeDevice()
    vi.spyOn(device.library, 'add').mockRejectedValue(new WorkspaceError('quota'))
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Record…' }, { timeout: 10_000 }))
    await screen.findByText(/^No microphone or audio interface/)
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await user.click(await screen.findByRole('button', { name: 'Record' }))
    act(() => inputs.hear(1))
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    await screen.findByRole('button', { name: 'Download take' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on an empty library', async () => {
    await renderApp(fakeDevice(), 'samples')
    await userEvent
      .setup()
      .click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    screen.getByRole('button', { name: 'Import audio' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the library with a sample picked', async () => {
    const device = withCard()
    const bytes = md7Wav(4800)
    const info = readWavInfo(bytes)
    if (info.status !== 'ok') throw new Error('bad fixture')
    await device.library.add({
      name: 'Snare',
      fileName: 'Snare.wav',
      original: bytes,
      originalInfo: info.info,
      md7: bytes,
      md7Info: info.info,
      music: { bpm: 93.5, key: { tonic: 9, minor: true } },
    })
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    // The pad chosen before stays chosen until another is picked.
    await user.click(await screen.findByRole('radio', { name: /Snare/ }))
    await screen.findByRole('heading', { name: 'Snare' })
    // With the kind, tempo and key filters open.
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    screen.getByRole('combobox', { name: 'Filter by musical key' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the library asking before it removes a sample', async () => {
    const device = withCard()
    const bytes = md7Wav(4800)
    const info = readWavInfo(bytes)
    if (info.status !== 'ok') throw new Error('bad fixture')
    await device.library.add({
      name: 'Snare',
      fileName: 'Snare.wav',
      original: bytes,
      originalInfo: info.info,
      md7: bytes,
      md7Info: info.info,
    })
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    await user.click(await screen.findByRole('radio', { name: /Snare/ }))
    await user.click(await screen.findByRole('button', { name: 'Snare actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }))
    await screen.findByRole('dialog', { name: 'Remove Snare?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the Patches User tab with a user patch’s editor open', async () => {
    await renderApp(withCard(), 'patches')
    const user = userEvent.setup()
    // The User tab counts the active Set's patches, which load after the card opens. The query
    // stays inside the tab list: each retry of a screen-wide one walks the whole patch table.
    const tabs = await screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
    await user.click(await within(tabs).findByRole('tab', { name: 'User9' }, { timeout: 10_000 }))
    await user.click(screen.getByRole('button', { name: 'KICK.wav' }))
    await user.click(screen.getByRole('button', { name: 'Edit sample' }))
    await screen.findByRole('tab', { name: 'Trim and tune' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on Sound design with its plain MIDI controls', async () => {
    const device = withCard()
    controlTime()
    await renderApp(device, 'sound')
    await screen.findByRole('complementary', { name: 'Sound design' }, { timeout: 10_000 })
    // An MD-7 that doesn't answer SysEx is waited for first.
    await giveUpOnMd7(device)
    screen.getByRole('slider', { name: 'Cutoff' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the Synth screen with a Juno patch’s settings open', async () => {
    await renderApp(withCard(), 'patches')
    await openDetails(userEvent.setup(), 'Juno A11 Brass Set 1')
    await screen.findByRole('region', { name: 'Settings of Juno A11 Brass Set 1' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on an edited Juno patch, and after it is reset', async () => {
    const device = withCard()
    const juno = junoToHex({ ...junoFactoryPatch(0), vcfFreq: 5 })
    device.patchMeta.items.set(0, { index: 0, favourite: false, tags: [], juno })
    await renderApp(device, 'patches')
    const user = userEvent.setup()
    await screen.findByText('Edited')
    await showOnly('Brass Set 1')
    await openDetails(user, 'Juno A11 Brass Set 1')
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    await screen.findByRole('button', { name: 'Undo reset' })
    await expectNoAxeViolations()
  })

  it('has no axe violations renaming a patch, then with its own name', async () => {
    await renderApp(withCard(), 'patches?edit=0')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Rename Juno A11 Brass Set 1' }))
    await expectNoAxeViolations()
    await user.keyboard('Fanfare{Enter}')
    await screen.findByRole('heading', { name: 'Fanfare' })
    await expectNoAxeViolations()
  })

  it('has no axe violations saving a patch to the MD-7, asking which version to keep', async () => {
    const device = withCard()
    const patches = new TextEncoder().encode('MD7-PATCHES 1\n0 v0a1Z\n')
    giveCard(device.md7, { capabilities: 67, delayMs: 0, files: { 'patches.txt': patches } })
    const juno = junoToHex({ ...junoFactoryPatch(0), vcfFreq: 5 })
    device.patchMeta.items.set(0, { index: 0, favourite: false, tags: [], juno })
    await renderApp(device, 'patches?edit=0')
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', {
        name: 'Save to MD-7',
        description: 'Not on the MD-7 yet',
      }),
    )
    await screen.findByRole('dialog', { name: 'The MD-7 has a different version' })
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Replace it' }))
    await screen.findByRole('button', { name: 'Saved' })
    await expectNoAxeViolations()
  })

  it('has no axe violations saying what making the card match this browser changes', async () => {
    const device = withCard([...typicalCard().files, ['patches.txt', 'MD7-PATCHES 1\n128 v0a1Z\n']])
    const juno = junoToHex({ ...junoFactoryPatch(0), vcfFreq: 5 })
    device.patchMeta.items.set(0, { index: 0, favourite: false, tags: [], juno })
    await renderApp(device, 'patches')
    const user = userEvent.setup()
    await screen.findByText('Edited')
    await user.click(screen.getByRole('button', { name: 'Other ways to save' }))
    const match = await screen.findByRole('menuitem', { name: 'Make the card match this browser…' })
    // Off while the card is still being read.
    await waitFor(() => expect(match.getAttribute('aria-disabled')).not.toBe('true'), {
      timeout: 5000,
    })
    await expectNoAxeViolations()
    await user.click(match)
    await screen.findByRole('region', { name: 'Going back to the factory sound' })
    await expectNoAxeViolations()
  })

  it('has no axe violations while a patch’s synth loads, plays and fails', async () => {
    const device = withCard()
    // Patches play on an MD-7 while there is one.
    device.md7.disconnect()
    device.synth.slow = true
    await renderApp(device, 'patches')
    const user = userEvent.setup()
    await showOnly('Brass Set 1')
    const play = screen.getByRole('button', { name: 'Play Juno A11 Brass Set 1' })
    await user.click(play)
    await screen.findByText('Loading the synth…')
    await expectNoAxeViolations()
    await act(async () => device.synth.finishLoading())
    await waitFor(() => expect(play.getAttribute('aria-pressed')).toBe('true'))
    await expectNoAxeViolations()
    // The preview ends by itself after about three seconds.
    await waitFor(() => expect(play.getAttribute('aria-pressed')).toBe('false'), { timeout: 5000 })
    device.synth.failWith = 'synth.load-failed'
    await user.click(play)
    await screen.findByRole('alert')
    await expectNoAxeViolations()
  })

  it('has no axe violations on the Synth screen with a DX7 patch’s settings open', async () => {
    await renderApp(withCard(), 'patches')
    const user = userEvent.setup()
    await showOnly('DX7 BRASS 1')
    await openDetails(user, 'DX7 BRASS 1')
    await screen.findByRole('region', { name: 'Settings of DX7 BRASS 1' })
    await expectNoAxeViolations()
    // Another operator’s tab.
    await user.click(screen.getByRole('tab', { name: 'Op 2' }))
    await expectNoAxeViolations()
    for (const name of ['Pitch envelope', 'Not played by the MD-7']) {
      await user.click(screen.getByRole('tab', { name }))
      await expectNoAxeViolations()
    }
    await user.click(screen.getByRole('button', { name: 'Change algorithm' }))
    await screen.findByRole('radiogroup', { name: 'Algorithm' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on an edited DX7 patch', async () => {
    const device = withCard()
    const dx7 = dx7ToHex({ ...dx7FactoryVoice(128), algorithm: 5 })
    device.patchMeta.items.set(128, { index: 128, favourite: false, tags: [], dx7 })
    await renderApp(device, 'patches')
    const user = userEvent.setup()
    await screen.findByText('Edited')
    await showOnly('DX7 BRASS 1')
    await openDetails(user, 'DX7 BRASS 1')
    await screen.findByRole('button', { name: 'Reset' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the Synth screen’s keys, held, shifted and on the MD-7', async () => {
    await renderApp(withCard(), 'patches')
    const user = userEvent.setup()
    await showOnly('Brass Set 1')
    const key = screen.getByRole('button', { name: 'Key C4' })
    key.focus()
    await user.keyboard('{ >}')
    await waitFor(() => expect(key.getAttribute('data-held')).toBe('true'))
    await expectNoAxeViolations()
    await user.keyboard('{/ }xx')
    await user.click(screen.getByRole('radio', { name: 'MD-7' }))
    await expectNoAxeViolations()
  })

  it('has no axe violations on a silent patch, with Play and the keys off', async () => {
    await renderApp(withCard(), 'patches')
    await showOnly('Orchestral Pad')
    await openDetails(userEvent.setup(), 'Juno B23 Orchestral Pad')
    expect(screen.getByRole('button', { name: 'Key C4' }).getAttribute('aria-disabled')).toBe(
      'true',
    )
    await expectNoAxeViolations()
  })

  it('has no axe violations tagging a factory patch, with chips and the tag picker', async () => {
    const device = withCard()
    device.patchMeta.items.set(0, { index: 0, favourite: false, tags: ['brass'] })
    device.patchMeta.items.set(1, { index: 1, favourite: false, tags: ['bright'] })
    await renderApp(device, 'patches')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Tag Juno A11 Brass Set 1' }))
    await screen.findByRole('dialog', { name: 'Tags for Juno A11 Brass Set 1' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the Edit audio tab with a selection and the Effects menu open', async () => {
    await renderApp(withCard(), 'samples')
    const user = userEvent.setup()
    await openSlot(user, 258)
    await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
    await screen.findByRole('toolbar', { name: 'Edit tools' })
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    await user.click(screen.getByRole('button', { name: 'Effects' }))
    await screen.findByRole('menu', { name: 'Effects' })
    await expectNoAxeViolations()
  })

  it('has no axe violations with a pad undone, then its slot’s editor open', async () => {
    await renderApp(withCard(), 'kit')
    const user = userEvent.setup()
    const pad = await screen.findByRole('button', { name: 'C4: KICK.wav' }, { timeout: 10_000 })
    pad.focus()
    await user.keyboard('{Delete}')
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText('Undone: C4 cleared.')
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Edit KICK' }))
    await screen.findByRole('slider', { name: 'Trim start' })
    await expectNoAxeViolations()
  })

  it('has no axe violations with an Edit audio effect dialog open', async () => {
    await renderApp(withCard(), 'samples')
    const user = userEvent.setup()
    await openSlot(user, 258)
    await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
    await user.click(await screen.findByRole('button', { name: 'Effects' }))
    await user.click(screen.getByRole('menuitem', { name: 'Adjustable fade…' }))
    await screen.findByRole('dialog', { name: 'Adjustable fade' })
    await expectNoAxeViolations()
  })

  it('has no axe violations slicing a loop into a kit', async () => {
    const device = withCard()
    // Seed the Library before the Samples screen lists it.
    await device.openCard()
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    await user.click(await screen.findByRole('radio', { name: /^BREAK_96/ }))
    await user.click(screen.getByRole('button', { name: 'BREAK_96 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Slice into kit…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Slice BREAK_96 into a kit' })
    await within(dialog).findByRole('slider', { name: 'Start of piece 1' })
    await expectNoAxeViolations()
    await user.click(within(dialog).getByRole('radio', { name: 'Equal parts' }))
    await expectNoAxeViolations()
  })

  it('has no axe violations on the library with role and facet filters and the Role menu', async () => {
    const device = withCard()
    await device.openCard()
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    await user.click(await screen.findByRole('radio', { name: /^KICK/ }))
    screen.getByRole('combobox', { name: 'Role of KICK' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    await user.click(screen.getByRole('button', { name: /^Loops/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick all shown' }))
    await user.click(screen.getByRole('button', { name: /^Role for the/ }))
    await expectNoAxeViolations()
  })

  it('has no axe violations on the kit with its crate narrowed to a tag', async () => {
    const device = withCard()
    await device.openCard()
    for (const sample of await device.library.list()) {
      if (/KICK|SNARE/.test(sample.name)) {
        await device.library.update(sample.id, { tags: ['808'], role: 'kick' })
      }
    }
    await renderApp(device, 'kit')
    const select = await screen.findByRole('combobox', { name: 'Only slots with' })
    await userEvent.setup().selectOptions(select, '808 (2)')
    await screen.findByText('2 of 9 samples match.')
    await expectNoAxeViolations()
  })

  it('has no axe violations editing a pad’s sample, then on an empty pad', async () => {
    const device = withCard()
    await device.openCard()
    await renderApp(device, 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit KICK' }))
    screen.getByRole('slider', { name: 'Trim start' })
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Previous pad' }))
    screen.getByText('Click a sample below to put it on C5')
    await expectNoAxeViolations()
  })

  it('has no axe violations tagging a kit key’s sample from its menu', async () => {
    const device = withCard()
    await device.openCard()
    await renderApp(device, 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Key C4 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Tags…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tags for KICK.wav' })
    await within(dialog).findByRole('textbox', { name: 'New tag' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on a slot’s Tags tab', async () => {
    const device = withCard()
    await device.openCard()
    const kick = (await device.library.list()).find((sample) => sample.name === 'KICK')!
    await device.library.update(kick.id, { tags: ['808', 'a very long tag name for a kick'] })
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await openSlot(user, 258)
    await user.click(screen.getByRole('tab', { name: 'Tags' }))
    const panel = screen.getByRole('tabpanel', { name: 'Tags' })
    await within(panel).findByRole('list', { name: 'Tags on KICK.wav' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on a Library with no tags yet, a row’s Tags… open', async () => {
    const device = withCard()
    await device.openCard()
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    await screen.findByText(/^No tags yet\. Tag samples/)
    const list = screen.getByRole('group', { name: 'Samples' })
    await user.click(within(list).getAllByRole('button', { name: /^Tags for / })[1]!)
    const popover = await screen.findByRole('dialog', { name: /^Tags for / })
    within(popover).getByText('No tags yet. Type one above and press Enter to add it.')
    await expectNoAxeViolations()
  })

  it('has no axe violations editing a Library sample, asking before it loses the edit', async () => {
    const device = withCard()
    await device.openCard()
    await renderApp(device, 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
    await user.click(await screen.findByRole('radio', { name: /^BREAK_96/ }))
    // It's in a slot, so its Library copy is edited from the menu.
    await user.click(screen.getByRole('button', { name: 'BREAK_96 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit the Library copy…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit BREAK_96' })
    const editor = await within(dialog).findByRole('group', { name: 'Edit audio' })
    await user.click(within(editor).getByRole('button', { name: 'Select all' }))
    await user.click(within(editor).getByRole('button', { name: 'Crop to selection' }))
    await expectNoAxeViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await screen.findByRole('dialog', { name: 'Discard unsaved edits?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations asking before a slot is cleared', async () => {
    await renderApp(withCard(), 'samples')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: /, slot 258$/ }, { timeout: 10_000 }))
    await user.click(screen.getByRole('button', { name: 'Remove from set…' }))
    await screen.findByRole('dialog', { name: 'Clear slot 258?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations showing how the set differs from the MD-7’s', async () => {
    const { device, unit, set } = await deviceWithSetOnUnit()
    await renderApp(device, 'home')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'More set and card actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Open MD-7’s card over USB' }))
    await screen.findByRole('button', { name: 'MD-7 connected' }, { timeout: 5000 })
    editOnUnit(unit, set)
    await user.click(await screen.findByRole('button', { name: 'Update set' }, { timeout: 5000 }))
    await screen.findByRole('dialog', { name: /from the MD-7\?$/ })
    await expectNoAxeViolations()
  })

  it('has no axe violations with the set switcher open', async () => {
    await renderApp(withCard(), 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /^Set: / }))
    await screen.findByRole('listbox', { name: 'Sets' })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the sets screen with the versions and name dialogs', async () => {
    await renderApp(withCard(brokenCard().files), 'home')
    const user = userEvent.setup()
    // A fix saves a second version, so the list has one to restore.
    await user.click(await screen.findByRole('button', { name: /problems to look at$/ }))
    await user.click(screen.getByRole('button', { name: 'Clear slot 259' }))
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: /^Actions for / }))
    await user.click(screen.getByRole('menuitem', { name: 'Versions…' }))
    const versions = await screen.findByRole('dialog', { name: /^Versions of / })
    await within(versions).findByRole(
      'button',
      { name: /^Restore the version from / },
      { timeout: 5_000 },
    )
    await expectNoAxeViolations()
    await user.click(within(versions).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: /^Actions for / }))
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }))
    await screen.findByRole('dialog', { name: /^Rename / })
    await expectNoAxeViolations()
  })

  it('has no axe violations with the New set from card dialog open', async () => {
    await renderApp(withCard(), 'home')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'More set and card actions' }))
    const item = screen.getByRole('menuitem', { name: 'New set from card' })
    // It waits while the card opens.
    await waitFor(() => expect(item.getAttribute('aria-disabled')).toBeNull())
    // New set's menu, open.
    await expectNoAxeViolations()
    await user.click(item)
    await screen.findByRole('dialog', { name: 'New set from card' })
    await expectNoAxeViolations()
  })

  it('has no axe violations importing a zip as a set, and refusing one', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet())
    await renderApp(device, 'home')
    const input = screen.getByLabelText('Zip file to import as a new set')
    const zip = zipSync({ 'kick.wav': md7Wav(10) })
    fireEvent.change(input, { target: { files: [new File([zip.slice().buffer], 'kit.zip')] } })
    expect(screen.getByText('Importing the zip…')).toBeTruthy()
    await expectNoAxeViolations()
    await screen.findByRole('alert')
    await expectNoAxeViolations()
  })

  it('has no axe violations with a set’s menu open', async () => {
    const device = withCard(brokenCard().files)
    await device.sets.put(emptySet())
    await renderApp(device, 'home')
    const radio = await screen.findByRole('radio', { checked: true })
    await userEvent
      .setup()
      .click(within(radio.closest('li')!).getByRole('button', { name: /^Actions for / }))
    await screen.findByRole('menuitem', { name: 'Apply to card' })
    await expectNoAxeViolations()
  })

  it('has no axe violations with the apply dialog open', async () => {
    const device = withCard()
    await device.sets.put(emptySet())
    await renderApp(device, 'home')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Actions for Empty' }))
    await user.click(screen.getByRole('menuitem', { name: 'Apply to card' }))
    const dialog = await screen.findByRole('dialog', { name: /^Apply Empty to / })
    // Applying an empty Set leaves every file the card's manifest used unused.
    within(dialog).getByRole('checkbox', { name: 'Remove files no longer used' })
    await expectNoAxeViolations()
  })

  it('has no axe violations with several sets on the card, and asking to switch', async () => {
    const card = new MemoryCardStore(typicalCard().files)
    for (const [id, name] of [
      ['one', 'Beats'],
      ['two', 'Bass'],
    ]) {
      await card.write(`SETS/${id}.json`, serialiseSetFile({ id, name, info: emptySet().info }))
    }
    await card.write('SETS/broken.json', 'not json')
    await renderApp(fakeDevice({ seedSet: true, card }), 'home')
    const button = await screen.findByRole('button', { name: 'Make Beats active' })
    await expectNoAxeViolations()
    await userEvent.setup().click(button)
    screen.getByRole('dialog', { name: 'Make Beats active on MD7?' })
    await expectNoAxeViolations()
  })

  it('has no axe violations saying how to get the card ready', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet())
    await renderApp(device, 'home')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Actions for Empty' }))
    await user.click(screen.getByRole('menuitem', { name: 'Apply to card' }))
    screen.getByRole('dialog', { name: 'Get your SD card ready' })
    await expectNoAxeViolations()
  })

  it('has no axe violations connected to the MD-7 over USB, and sending a set to it', async () => {
    const device = fakeDevice()
    giveCard(device.md7, { delayMs: 0 })
    await device.sets.put(emptySet())
    await renderApp(device, 'home')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'More set and card actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Open MD-7’s card over USB' }))
    await screen.findByRole('button', { name: 'MD-7 connected' }, { timeout: 5_000 })
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Actions for Empty' }))
    await user.click(screen.getByRole('menuitem', { name: 'Apply to card' }))
    const dialog = await screen.findByRole(
      'dialog',
      { name: /^Apply Empty to / },
      { timeout: 5_000 },
    )
    within(dialog).getByText(/Only the files that differ are sent/)
    await expectNoAxeViolations()
  })

  it('has no axe violations warning of empty pads, then saying what to do next', async () => {
    const device = fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })
    const [seeded] = await device.sets.list()
    const kit = seeded.info.kit.map(() => KIT_EMPTY)
    await device.sets.put({ ...seeded, info: { ...seeded.info, kit } })
    await renderApp(device, 'home')
    const user = userEvent.setup()
    const button = await screen.findByRole('button', { name: 'Apply to card' })
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false))
    await user.click(button)
    const dialog = await screen.findByRole('dialog', { name: /^Apply .+ to / }, { timeout: 5_000 })
    within(dialog).getByRole('button', { name: 'Put my samples on the pads' })
    await expectNoAxeViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Apply' }))
    await screen.findByRole('dialog', { name: 'Next, on your MD-7' }, { timeout: 5_000 })
    await expectNoAxeViolations()
  })

  it('has no axe violations on the card screen with no card open', async () => {
    await renderApp(fakeDevice(), 'home')
    await expectNoAxeViolations()
  })

  it('has no axe violations offering a new version, and in a tab it has left behind', async () => {
    const state = { status: 'ready', update: 'waiting' } as const
    vi.spyOn(offline, 'getState').mockReturnValue(state)
    await renderApp(withCard(), 'kit')
    screen.getByRole('button', { name: 'Load new version' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Editor settings' }))
    screen.getByRole('region', { name: 'Offline use' })
    await expectNoAxeViolations()

    cleanup()
    vi.spyOn(databaseOutdated, 'get').mockReturnValue(true)
    await renderApp(withCard(), 'kit')
    screen.getByRole('dialog', { name: 'This tab is out of date' })
    await expectNoAxeViolations()
  })

  it('has no axe violations with the editor settings, MIDI log and virtual MD-7 open', async () => {
    // Shows the switch that stops visits being counted.
    vi.stubEnv('VITE_CF_BEACON_TOKEN', 'test-token')
    onTestFinished(() => void vi.unstubAllEnvs())
    await renderApp(withCard(), 'kit')
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Editor settings' }))
    const settings = screen.getByRole('dialog', { name: 'Settings' })
    await expectNoAxeViolations()
    await user.click(within(settings).getByRole('button', { name: 'Close' }))

    await user.click(screen.getByRole('button', { name: /^MIDI log/ }))
    screen.getByRole('dialog', { name: 'MIDI message log' })
    await expectNoAxeViolations()

    cleanup()
    await renderApp(withCard(), 'kit')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Virtual MD-7' }))
    screen.getByRole('complementary', { name: 'Virtual MD-7' })
    await expectNoAxeViolations()
  })

  it('has no axe violations backing up, restoring and when a restore fails', async () => {
    const device = withCard()
    let made: () => void = () => {}
    device.backup = async () => ({
      create: () =>
        new Promise((resolve) => {
          made = () => resolve({ file: new Blob(), name: 'backup.zip', leftOut: ['Kick'] })
        }),
      open: async () => ({
        createdAt: 0,
        samples: 2,
        sets: 1,
        patches: 1,
        restore: () => Promise.reject(new BackupError('damaged')),
      }),
    })
    await renderApp(device, 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Editor settings' }))
    await expectNoAxeViolations()
    await user.click(screen.getByRole('button', { name: 'Back up' }))
    await screen.findByText(/^Backing up…/)
    await user.click(screen.getByRole('button', { name: 'Editor settings' }))
    await expectNoAxeViolations()
    made()
    await screen.findByText(/^Backed up to/)
    await expectNoAxeViolations()

    await user.upload(screen.getByLabelText('Backup to restore'), new File(['zip'], 'backup.zip'))
    const dialog = await screen.findByRole('dialog', { name: 'Restore a backup' })
    await expectNoAxeViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Restore' }))
    await within(dialog).findByRole('alert')
    await expectNoAxeViolations()
  })

  it('has no axe violations on the MD-7 Screen window with a note picked', async () => {
    await renderApp(withCard(), 'kit')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'MD-7 Screen' }))
    const guide = await screen.findByRole('complementary', { name: 'MD-7 Screen' })
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('switch', { name: 'Show help' }))
    await user.click(within(guide).getByRole('button', { name: '5. Filter' }))
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('tab', { name: 'Drum Looper' }))
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('tab', { name: 'Beat & Sampler' }))
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('tab', { name: 'Sequencer' }))
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('tab', { name: 'Turntable' }))
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('tab', { name: 'MIDI / USB' }))
    await expectNoAxeViolations()
    await user.click(within(guide).getByRole('tab', { name: 'Settings' }))
    await expectNoAxeViolations()
    localStorage.removeItem('md7.screenHelp')
  })

  it('has no axe violations with the Synthesizer page’s controls on the live screen', async () => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { capabilities: 63, screenObjects: true })
    unit.showScreen({ mode: 0, page: 1, row: 0x7f, text: 'FREE PLAY', tree: demoTree() })
    await renderApp(device, 'kit')
    await userEvent.setup().click(screen.getByRole('button', { name: 'MD-7 Screen' }))
    const guide = await screen.findByRole('complementary', { name: 'MD-7 Screen' })
    await within(guide).findByRole('slider', { name: 'Filter cutoff' }, { timeout: 5000 })
    await expectNoAxeViolations()
  })

  it('has no axe violations with the Drum Looper’s controls on the live screen', async () => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { capabilities: 63, screenObjects: true })
    unit.showScreen({ mode: 2, page: 6, row: 0x7f, text: 'LOOPER', tree: drumLooperTree() })
    await renderApp(device, 'kit')
    await userEvent.setup().click(screen.getByRole('button', { name: 'MD-7 Screen' }))
    const guide = await screen.findByRole('complementary', { name: 'MD-7 Screen' })
    await within(guide).findByRole('group', { name: '1. Kick' }, { timeout: 5000 })
    within(guide).getByRole('slider', { name: 'Swing' })
    await expectNoAxeViolations()
  })

  it.each([
    { name: 'MIDI / USB', mode: 6, page: 10, tree: midiTree(), first: 'USB MIDI' },
    { name: 'Settings', mode: 7, page: 4, tree: settingsTree(), first: 'Dual output' },
  ])(
    'has no axe violations with $name’s controls on the live screen',
    async ({ name, first, ...shown }) => {
      const device = fakeDevice()
      const unit = giveCard(device.md7, { capabilities: 63, screenObjects: true })
      unit.showScreen({ row: 0x7f, text: name, ...shown })
      await renderApp(device, 'kit')
      await userEvent.setup().click(screen.getByRole('button', { name: 'MD-7 Screen' }))
      const guide = await screen.findByRole('complementary', { name: 'MD-7 Screen' })
      await within(guide).findByRole('switch', { name: first }, { timeout: 5000 })
      await expectNoAxeViolations()
    },
  )

  it('has no axe violations mirroring the MD-7’s screen in the guide', async () => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { capabilities: 31, screenObjects: true })
    unit.showScreen({
      mode: 7,
      page: 4,
      row: 1,
      text: 'SETTINGS\nBrightness',
      tree: settingsTree(),
    })
    await renderApp(device, 'kit')
    await userEvent.setup().click(screen.getByRole('button', { name: 'MD-7 Screen' }))
    const guide = await screen.findByRole('complementary', { name: 'MD-7 Screen' })
    await within(guide).findByRole('img', { name: 'Your MD-7’s screen: Settings, settings' })
    await expectNoAxeViolations()
    // Older firmware can't be switched, so it shows an example and the way back.
    await userEvent.setup().click(within(guide).getByRole('tab', { name: 'MIDI / USB' }))
    await within(guide).findByRole('button', { name: 'Back to live' })
    await expectNoAxeViolations()
    await userEvent.setup().click(within(guide).getByRole('switch', { name: 'Show help' }))
    await expectNoAxeViolations()
    localStorage.removeItem('md7.screenHelp')
  })
})
