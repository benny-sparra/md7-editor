import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { dx7FactoryVoice, dx7FromHex, dx7ToHex } from '@/lib/patches/dx7'
import { dx7ToAmy } from '@/lib/patches/dx7-amy'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { junoFactoryPatch, junoToHex } from '@/lib/patches/juno'
import { junoToAmy } from '@/lib/patches/juno-amy'
import { factoryPatchWire } from '@/lib/patches/wire'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { typicalCard } from '@/test/fixtures/cards'
import { backToPatches, openDetails } from '@/test/open-patch'
import '@/test/all-screens'

/** With no MD-7 plugged in, unless asked: patches play on it while there is one. */
const patchesDevice = ({ withCard = true, withMd7 = false } = {}) => {
  const device = fakeDevice({
    seedSet: true,
    card: withCard ? new MemoryCardStore(typicalCard().files) : null,
  })
  if (!withMd7) device.md7.disconnect()
  return device
}

async function renderPatches({ withCard = true, device = patchesDevice({ withCard }) } = {}) {
  window.history.replaceState(null, '', '/patches')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  // The screen loads lazily and renders every factory patch, which takes a while under full-suite load.
  return screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
}

/** Moves focus to the Synth screen's keys, and returns the shown patch's box. */
async function focusKeys() {
  const keys = await screen.findByRole('toolbar', { name: 'Keyboard keys' }, { timeout: 10_000 })
  act(() => within(keys).getByRole('button', { name: 'Key C4' }).focus())
  return keys.closest('section')!
}

/** Taps a computer key on the keys in `keyboard`, then says which patch the synth was last given. */
async function patchPlayed(keyboard: HTMLElement, device: ReturnType<typeof patchesDevice>) {
  within(keyboard).getByRole('button', { name: 'Key C4' }).focus()
  const loads = device.synth.patches.length
  fireEvent.keyDown(document.activeElement!, { code: 'KeyA' })
  await waitFor(() => expect(device.synth.patches.length).toBeGreaterThan(loads))
  fireEvent.keyUp(document.activeElement!, { code: 'KeyA' })
  return device.synth.patches.at(-1)
}

const factoryWire = (name: string) =>
  factoryPatchWire(FACTORY_PATCHES.find((p) => p.name === name)!)

/** The list's patches, in order. */
const listed = (root: HTMLElement = document.body) =>
  [...within(root).getByRole('list', { name: 'Patches' }).children] as HTMLElement[]

/** `matchMedia` for someone who has asked for reduced motion. */
const stillMotion = () => ({
  matches: true,
  addEventListener: () => {},
  removeEventListener: () => {},
})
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
  it('keeps the preview note behind an info button, swapped for the slots’ on User', async () => {
    const tabs = await renderPatches()
    expect(
      screen.getByRole('button', {
        name: 'About patch previews',
        description: /It isn’t a recording of the MD-7\.$/,
      }),
    ).toBeTruthy()
    await userEvent.setup().click(within(tabs).getByRole('tab', { name: /^User/ }))
    expect(screen.queryByRole('button', { name: 'About patch previews' })).toBeNull()
    expect(screen.getByText(/^On the MD-7, sample slots are used in /)).toBeTruthy()
  })

  it('has a Play for every factory patch, described as a preview in the browser', async () => {
    await renderPatches()
    await screen.findByRole('button', { name: 'Play Juno A11 Brass Set 1' })
    for (const name of ['Juno A11 Brass Set 1', 'DX7 BRASS 1', 'dpwe piano', 'amyboard default']) {
      const play = screen.getByRole<HTMLButtonElement>('button', { name: `Play ${name}` })
      expect(play.disabled).toBe(false)
      expect(
        document.getElementById(play.getAttribute('aria-describedby') ?? '')?.textContent,
      ).toMatch(/It isn’t a recording of the MD-7\.$/)
    }
  })

  it('plays the piano and AMYboard patches, each with its own sound', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    for (const patch of FACTORY_PATCHES.slice(-2)) {
      await user.click(screen.getByRole('button', { name: `Play ${patch.name}` }))
    }
    await waitFor(() =>
      expect(device.synth.patches).toEqual(
        FACTORY_PATCHES.slice(-2).map((p) => factoryPatchWire(p)),
      ),
    )
  })

  it('says why a silent patch can’t be played, until an edit gives it a sound', async () => {
    await renderPatches()
    await focusKeys()
    const user = userEvent.setup()
    const play = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Play Juno B23 Orchestral Pad',
    })
    const why = (element: HTMLElement) =>
      document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent
    expect(play.disabled).toBe(true)
    expect(why(play)).toMatch(/is silent: its VCA level is at zero\./)
    expect(within(play.closest('li')!).getByText('Silent')).toBeTruthy()

    await openDetails(user, 'Juno B23 Orchestral Pad')
    const key = screen.getByRole('button', { name: 'Key C4' })
    expect(key.getAttribute('aria-disabled')).toBe('true')
    expect(why(key)).toMatch(/is silent: its VCA level is at zero\./)
    fireEvent.keyDown(key, { code: 'KeyA' })
    expect(key.hasAttribute('data-held')).toBe(false)
    expect(document.querySelector('[data-ripple]')).toBeNull()

    const vca = within(screen.getByRole('group', { name: 'VCA' }))
    expect(screen.getByText(/· Silent$/)).toBeTruthy()
    fireEvent.change(vca.getByRole('slider', { name: 'Level' }), { target: { value: '80' } })
    expect(key.getAttribute('aria-disabled')).toBeNull()
    expect(screen.queryByText(/· Silent$/)).toBeNull()
    await backToPatches(user)
    const sounds = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Play Juno B23 Orchestral Pad',
    })
    expect(sounds.disabled).toBe(false)
    expect(within(sounds.closest('li')!).queryByText('Silent')).toBeNull()
  })

  it('plays the first patch on the keyboard until one is chosen', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    await focusKeys()
    await user.keyboard('{ >}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    expect(device.synth.patches).toEqual([junoToAmy(junoFactoryPatch(0))])
    await user.keyboard('{/ }')

    // Opening a patch chooses it.
    await openDetails(user, 'DX7 BRASS 1')
    await backToPatches(user)
    expect(await patchPlayed(await focusKeys(), device)).toBe(factoryWire('DX7 BRASS 1'))
    // So does playing one.
    await user.click(screen.getByRole('button', { name: 'Play dpwe piano' }))
    expect(await patchPlayed(await focusKeys(), device)).toBe(factoryWire('dpwe piano'))
  })

  it('comes back to the patch last chosen', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    await user.click(screen.getByRole('link', { name: 'Home' }))
    await user.click(screen.getByRole('link', { name: 'Synth' }))
    const box = await screen.findByRole('region', { name: 'DX7 BRASS 1' }, { timeout: 10_000 })
    expect(await patchPlayed(box, device)).toBe(factoryWire('DX7 BRASS 1'))
  })

  it('plays C4 to C5 from the computer keys, labelled on each key', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const keyboard = await focusKeys()
    const keys = within(keyboard).getByRole('toolbar', { name: 'Keyboard keys' })
    expect(
      within(keys)
        .getAllByRole('button', { name: /^Key / })
        .sort((a, b) => Number(a.dataset.key) - Number(b.dataset.key))
        .map((key) => key.getAttribute('aria-keyshortcuts'))
        .join(''),
    ).toBe('AWSEDFTGYHUJK')
    const sounding = () => [...device.synth.sounding].sort((a, b) => a - b)
    const user = userEvent.setup()

    await user.keyboard('{a>}{w>}{k>}')
    await waitFor(() => expect(sounding()).toEqual([60, 61, 72]))
    await user.keyboard('{/a}{/w}{/k}')
    await waitFor(() => expect(sounding()).toEqual([]))
    // They work from anywhere on the screen, a knob just moved included.
    await openDetails(user, 'Juno A11 Brass Set 1')
    within(screen.getByRole('group', { name: 'VCF' }))
      .getByRole('slider', { name: 'Cutoff' })
      .focus()
    await user.keyboard('{d>}')
    await waitFor(() => expect(sounding()).toEqual([64]))
    // The key-up counts even if focus has left by then.
    act(() => screen.getByRole('link', { name: 'Home' }).focus())
    await user.keyboard('{/d}')
    expect(sounding()).toEqual([])
  })

  it('moves an octave with Z and X, ending the notes held', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const keyboard = await focusKeys()
    const status = within(keyboard).getAllByRole('status')[0]
    const up = within(keyboard).getByRole('button', { name: 'Octave up' })
    expect(up.getAttribute('aria-keyshortcuts')).toBe('X')
    const user = userEvent.setup()

    await user.keyboard('{a>}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    await user.keyboard('x')
    expect(device.synth.sounding.size).toBe(0)
    expect(status.textContent).toBe('C5–C6')
    await user.keyboard('{/a}{a>}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([72]))
    await user.keyboard('{/a}zzzzz')
    expect(status.textContent).toBe('C2–C3')
  })

  it('lights the keys whose notes the MD-7 plays, over the list and in the editor', async () => {
    const device = patchesDevice({ withMd7: true })
    await renderPatches({ device })
    const keyboard = await focusKeys()
    const lit = () =>
      [...document.querySelectorAll('[data-held]')].map((key) => key.getAttribute('aria-label'))
    const rings = () => document.querySelectorAll('[data-ripple]').length
    await within(keyboard).findByRole('radio', { name: 'MD-7' })

    act(() => device.md7.press(64))
    expect(lit()).toEqual(['Key E4'])
    expect(rings()).toBe(1)
    act(() => device.md7.release(64))
    expect(lit()).toEqual([])
    // A note the keys don't reach lights nothing until they're moved to it.
    act(() => device.md7.press(76))
    expect(lit()).toEqual([])
    const user = userEvent.setup()
    await user.keyboard('x')
    expect(lit()).toEqual(['Key E5'])
    act(() => device.md7.release(76))

    // The editor's keys are the same ones, in the same octave.
    await openDetails(user, 'Juno A11 Brass Set 1')
    expect(screen.getByText('C5–C6')).toBeTruthy()
    act(() => device.md7.press(74))
    expect(lit()).toEqual(['Key D5'])
    act(() => device.md7.release(74))
    expect(lit()).toEqual([])
  })

  it('rings a key once when the MD-7 sends back the note it was sent', async () => {
    const device = patchesDevice({ withMd7: true })
    await renderPatches({ device })
    // Connecting ends held notes, so it has to come first.
    await within(await focusKeys()).findByRole('radio', { name: 'MD-7' })
    const key = screen.getByRole('button', { name: 'Key C4' })
    const ring = () => key.parentElement!.querySelector('[data-ripple]')
    fireEvent.keyDown(key, { code: 'KeyA' })
    const first = ring()
    expect(first).toBeTruthy()
    act(() => device.md7.press(60))
    // Another strike would draw a new ring.
    expect(ring()).toBe(first)
    fireEvent.keyUp(key, { code: 'KeyA' })
    act(() => device.md7.release(60))
    expect(key.hasAttribute('data-held')).toBe(false)
  })

  it('ends a typed note once, whatever the key repeat, and when focus is lost or the screen goes', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    await focusKeys()
    const key = screen.getByRole('button', { name: 'Key C4' })
    const sounding = () => [...device.synth.sounding]
    const down = (more = {}) => fireEvent.keyDown(key, { code: 'KeyA', ...more })

    down()
    await waitFor(() => expect(sounding()).toEqual([60]))
    act(() => void window.dispatchEvent(new Event('blur')))
    expect(sounding()).toEqual([])
    // Still held as the browser comes back: its repeats start nothing.
    down({ repeat: true })
    expect(key.hasAttribute('data-held')).toBe(false)

    // A shortcut ends what is held, and is left to the browser.
    down()
    await waitFor(() => expect(sounding()).toEqual([60]))
    expect(fireEvent.keyDown(key, { code: 'KeyW', metaKey: true })).toBe(true)
    expect(sounding()).toEqual([])
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
      expect(down({ [modifier]: true })).toBe(true)
      expect(key.hasAttribute('data-held')).toBe(false)
    }

    down()
    await waitFor(() => expect(sounding()).toEqual([60]))
    await userEvent.setup().click(screen.getByRole('link', { name: 'Home' }))
    await waitFor(() => expect(sounding()).toEqual([]))
  })

  it('plays nothing from typing in a field', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    const box = await focusKeys()
    await user.type(screen.getByRole('searchbox'), 'asdfzx')
    expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('asdfzx')
    expect(within(box).getAllByRole('status')[0].textContent).toBe('C4–C5')
    expect(device.synth.notes).toEqual([])
  })

  it('holds a note while Space, Enter or the pointer holds its key', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    await focusKeys()
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    const keys = within(screen.getByRole('toolbar', { name: 'Keyboard keys' }))
    const all = keys.getAllByRole('button', { name: /^Key / })
    expect(all.map((key) => key.getAttribute('aria-label')).slice(0, 3)).toEqual([
      'Key C4',
      'Key C♯4',
      'Key D4',
    ])
    // One tab stop, moved with the arrow keys, Home and End.
    expect(all.filter((key) => key.tabIndex === 0)).toEqual([all[0]])
    all[0].focus()
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(document.activeElement).toBe(all[2])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(all[12])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(all[0])
    expect(all.filter((key) => key.tabIndex === 0)).toEqual([all[0]])

    await user.keyboard('{ >}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    expect(device.synth.patches).toEqual([dx7ToAmy(dx7FactoryVoice(128))])
    expect(all[0].dataset.held).toBe('true')
    await user.keyboard('{/ }')
    expect(device.synth.sounding.size).toBe(0)
    expect(all[0].dataset.held).toBeUndefined()

    await user.keyboard('{Enter>}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    await user.keyboard('{/Enter}')
    expect(device.synth.sounding.size).toBe(0)

    await user.pointer({ keys: '[MouseLeft>]', target: all[4] })
    await waitFor(() => expect([...device.synth.sounding]).toEqual([64]))
    await user.pointer({ keys: '[/MouseLeft]', target: all[4] })
    expect(device.synth.sounding.size).toBe(0)
    expect(device.synth.notes).toEqual([60, 60, 64])
  })

  it('sends a ring out from each key struck', async () => {
    await renderPatches()
    await focusKeys()
    const user = userEvent.setup()
    const ring = (key: HTMLElement) => key.parentElement!.querySelector('[data-ripple]')
    const c4 = screen.getByRole('button', { name: 'Key C4' })
    expect(document.querySelector('[data-ripple]')).toBeNull()

    await user.keyboard('{a>}')
    const first = ring(c4)!
    expect(first.getAttribute('aria-hidden')).toBe('true')
    expect(first.className).toContain('key-octave-0')
    // Striking a key already held sends nothing; striking it again starts the ring over.
    // jsdom has no active pointer for a synthetic event, and capturing one throws.
    c4.setPointerCapture = vi.fn()
    fireEvent.pointerDown(c4, { button: 0 })
    expect(ring(c4)).toBe(first)
    await user.keyboard('{/a}{a}')
    expect(ring(c4)).not.toBe(first)

    await user.keyboard('x{d}')
    expect(ring(screen.getByRole('button', { name: 'Key E5' }))!.className).toContain(
      'key-octave-up-1',
    )

    const g5 = screen.getByRole('button', { name: 'Key G5' })
    expect(ring(g5)).toBeNull()
    await user.pointer({ keys: '[MouseLeft]', target: g5 })
    expect(ring(g5)).not.toBeNull()
  })

  it('plays a short note for a click with no key or pointer behind it, as screen readers send', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    await focusKeys()
    await openDetails(userEvent.setup(), 'DX7 BRASS 1')
    fireEvent.click(screen.getByRole('button', { name: 'Key C4' }), { detail: 0 })
    await waitFor(() => expect(device.synth.notes).toEqual([60]))
    await waitFor(() => expect(device.synth.sounding.size).toBe(0))
  })

  it('moves the keyboard by octaves, saying why it stops at each end', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const keyboard = await focusKeys()
    const user = userEvent.setup()
    const octave = within(within(keyboard).getByRole('group', { name: 'Octave' }))
    const down = octave.getByRole('button', { name: 'Octave down' })
    const up = octave.getByRole('button', { name: 'Octave up' })
    const range = () => within(keyboard).getAllByRole('status')[0].textContent
    /** The dot that's lit, and the number over it. */
    const shown = () => {
      const group = within(keyboard).getByRole('group', { name: 'Octave' })
      expect(group.querySelectorAll('[data-octave]')).toHaveLength(5)
      const lit = [...group.querySelectorAll('[data-current]')]
      return [
        lit.map((dot) => dot.getAttribute('data-octave')),
        group.querySelector('p')?.textContent,
      ]
    }
    expect(range()).toBe('C4–C5')
    expect(shown()).toEqual([['0'], 'Octave0'])

    down.focus()
    await user.keyboard('{Enter}{Enter}')
    expect(range()).toBe('C2–C3')
    expect(shown()).toEqual([['-2'], 'Octave-2'])
    // It keeps focus at the limit.
    expect(down.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(down.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'This is the lowest octave.',
    )
    expect(document.activeElement).toBe(down)
    await user.keyboard('{Enter}')
    expect(range()).toBe('C2–C3')

    for (let i = 0; i < 4; i++) await user.click(up)
    expect(range()).toBe('C6–C7')
    expect(shown()).toEqual([['2'], 'Octave+2'])
    expect(up.getAttribute('aria-disabled')).toBe('true')
    screen.getByRole('button', { name: 'Key C6' }).focus()
    await user.keyboard('{ >}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([84]))
    await user.keyboard('{/ }')
  })

  it('plays an edit from the keyboard, and stops the preview to do it', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    await focusKeys()
    const user = userEvent.setup()
    const play = screen.getByRole('button', { name: 'Play Juno A11 Brass Set 1' })
    await user.click(play)
    await waitFor(() => expect(device.synth.sounding.size).toBe(1))
    await openDetails(user, 'Juno A11 Brass Set 1')
    const vcf = within(screen.getByRole('group', { name: 'VCF' }))
    fireEvent.change(vcf.getByRole('slider', { name: 'Cutoff' }), { target: { value: '9' } })

    screen.getByRole('button', { name: 'Key C4' }).focus()
    await user.keyboard('{ >}')
    // The preview's note is gone.
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    expect(device.synth.patches.at(-1)).toBe(junoToAmy({ ...junoFactoryPatch(0), vcfFreq: 9 }))
    await user.keyboard('{/ }')
  })

  it('plays a DX7 patch from the keyboard, as its factory voice', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    const play = screen.getByRole('button', { name: 'Play DX7 BRASS 1' })
    play.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(device.synth.notes).toContain(48))
    expect(device.synth.patches).toEqual([dx7ToAmy(dx7FactoryVoice(128))])
    expect(play.getAttribute('aria-label')).toBe('Stop')

    await user.keyboard('{Enter}')
    expect(play.getAttribute('aria-label')).toBe('Play DX7 BRASS 1')
    expect(device.synth.sounding.size).toBe(0)
  })

  it('loads the synth on the first Play, announcing it, then plays the patch', async () => {
    const device = patchesDevice()
    device.synth.slow = true
    await renderPatches({ device })
    const user = userEvent.setup()
    // Nothing is loaded by opening the screen.
    expect(device.synth.loads).toBe(0)

    const play = screen.getByRole('button', { name: 'Play Juno A11 Brass Set 1' })
    play.focus()
    await user.keyboard('{Enter}')
    expect(
      screen.getAllByRole('status').some((status) => status.textContent === 'Loading the synth…'),
    ).toBe(true)
    expect(play.getAttribute('aria-pressed')).toBe('true')
    expect(play.getAttribute('aria-label')).toBe('Stop')

    device.synth.finishLoading()
    await waitFor(() => expect(device.synth.notes).toContain(48))
    expect(screen.queryByText('Loading the synth…')).toBeNull()
    expect(device.synth.patches).toEqual([junoToAmy(junoFactoryPatch(0))])

    // Stop releases the note and gives the button back its name.
    await user.keyboard('{Enter}')
    expect(play.getAttribute('aria-pressed')).toBe('false')
    expect(play.getAttribute('aria-label')).toBe('Play Juno A11 Brass Set 1')
    expect(device.synth.sounding.size).toBe(0)
  })

  it('plays nothing when stopped while the synth is still loading', async () => {
    const device = patchesDevice()
    device.synth.slow = true
    await renderPatches({ device })
    const user = userEvent.setup()
    const play = screen.getByRole('button', { name: 'Play Juno A11 Brass Set 1' })
    await user.click(play)
    await user.click(play)
    expect(screen.queryByText('Loading the synth…')).toBeNull()
    await act(async () => device.synth.finishLoading())
    expect(device.synth.patches).toEqual([])
  })

  it('says in an alert why the synth couldn’t play', async () => {
    const device = patchesDevice()
    device.synth.failWith = 'synth.start-failed'
    await renderPatches({ device })
    const user = userEvent.setup()
    const play = screen.getByRole('button', { name: 'Play Juno A11 Brass Set 1' })
    await user.click(play)
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The synth loaded, but audio didn’t start.',
    )
    expect(play.getAttribute('aria-pressed')).toBe('false')

    // Dismissed, it comes back if the next try fails too.
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).toBeNull()
    await user.click(play)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })

  it('edits a Juno patch from the keyboard, saves it and plays the edit', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    await openDetails(user, 'Juno A11 Brass Set 1')
    const panel = screen.getByRole('region', { name: 'Settings of Juno A11 Brass Set 1' })
    expect(screen.getByText('Juno-106 · No. 0')).toBeTruthy()

    // A slider is a native range input, so the browser gives it the arrow keys, Home and End;
    // jsdom doesn't, so the change they make is sent directly.
    const env = within(panel).getByRole('group', { name: 'ENV' })
    const attack = within(env).getByRole('slider', { name: 'Attack' })
    attack.focus()
    expect(document.activeElement).toBe(attack)
    fireEvent.change(attack, { target: { value: '127' } })
    expect(attack.getAttribute('aria-valuetext')).toBe('1.0 s')

    // A switch is one tab stop: the arrow keys, Home and End move between its positions.
    const range = within(panel).getByRole('radiogroup', { name: 'Range' })
    const [sixteen, eight, four] = within(range).getAllByRole<HTMLInputElement>('radio')
    expect(sixteen.checked).toBe(true)
    sixteen.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(eight)
    expect(eight.checked).toBe(true)
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(four)
    expect(four.checked).toBe(true)
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(sixteen)
    await user.keyboard('{End}')
    await user.tab()
    expect(range.contains(document.activeElement)).toBe(false)
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(four)

    // An on/off setting is a switch, flipped with Space.
    const pulse = within(panel).getByRole<HTMLInputElement>('switch', { name: 'Pulse' })
    expect(pulse.checked).toBe(false)
    pulse.focus()
    await user.keyboard(' ')
    expect(pulse.checked).toBe(true)

    const edited = { ...junoFactoryPatch(0), envAttack: 127, range: 4 as const, pulse: true }
    await waitFor(() => expect(device.patchMeta.items.get(0)?.juno).toBe(junoToHex(edited)))

    // The envelope’s corners drag too: here the release’s end, to the far right. jsdom lays
    // nothing out, so the drawing is given its view box’s size.
    const release = env.querySelector<HTMLElement>('[data-point="4"]')!
    vi.spyOn(release.parentElement!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 400, 180),
    )
    fireEvent.pointerDown(release, { button: 0, pointerId: 1, clientX: 0, clientY: 156 })
    fireEvent.pointerMove(release, { pointerId: 1, clientX: 400, clientY: 156 })
    fireEvent.pointerUp(release, { pointerId: 1 })
    expect(within(env).getByRole<HTMLInputElement>('slider', { name: 'Release' }).value).toBe('127')
    edited.envRelease = 127
    expect(screen.getByText('Juno-106 · No. 0 · Edited')).toBeTruthy()

    await backToPatches(user)
    expect(screen.getByText('Edited')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Play Juno A11 Brass Set 1' }))
    await waitFor(() => expect(device.synth.patches).toEqual([junoToAmy(edited)]))
  })

  it('shows a saved edit again, resets it at once, and takes that back', async () => {
    const device = patchesDevice()
    const edited = { ...junoFactoryPatch(0), vcfFreq: 5 }
    device.patchMeta.items.set(0, {
      index: 0,
      favourite: false,
      tags: [],
      juno: junoToHex(edited),
    })
    await renderPatches({ device })
    const user = userEvent.setup()
    await screen.findByText('Edited')
    await openDetails(user, 'Juno A11 Brass Set 1')
    const panel = screen.getByRole('region', { name: 'Settings of Juno A11 Brass Set 1' })
    const cutoff = within(within(panel).getByRole('group', { name: 'VCF' })).getByRole('slider', {
      name: 'Cutoff',
    })
    expect(cutoff).toHaveProperty('value', '5')

    const reset = screen.getByRole('button', { name: 'Reset' })
    reset.focus()
    await user.keyboard('{Enter}')
    expect(cutoff).toHaveProperty('value', String(junoFactoryPatch(0).vcfFreq))
    await waitFor(() => expect(device.patchMeta.items.get(0)?.juno).toBeUndefined())
    expect(screen.getByText('Juno-106 · No. 0')).toBeTruthy()
    expect(screen.getByText(/^Juno A11 Brass Set 1 is back to the factory settings\./).role).toBe(
      'status',
    )

    // The same button takes it back, without moving focus.
    expect(document.activeElement).toBe(reset)
    expect(reset.textContent).toMatch(/^Undo reset/)
    await user.keyboard('{Enter}')
    expect(cutoff).toHaveProperty('value', '5')
    await waitFor(() => expect(device.patchMeta.items.get(0)?.juno).toBe(junoToHex(edited)))

    // A change after a reset is a new version, so there's nothing left to take back.
    await user.keyboard('{Enter}')
    fireEvent.change(cutoff, { target: { value: '9' } })
    expect(reset.textContent).toMatch(/^Reset/)
  })

  it('lists the card’s user patches after the factory ones, as the MD-7 does', async () => {
    const tabs = await renderPatches()
    await userPatchesLoaded(tabs)
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['All267', 'Juno-106128', 'DX7128', 'Piano1', 'AMYboard1', 'User9'])
    expect(
      listed()
        .slice(256, 260)
        .map((item) => item.textContent?.slice(0, 3)),
    ).toEqual(['256', '257', '258', '259'])
    const kick = listed()[258]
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
    expect(listed(panel)).toHaveLength(9)

    // A search looks in every bank, so it goes back to All; the tabs count their matches.
    await user.type(screen.getByRole('searchbox', { name: 'Search patches and tags' }), 'perc')
    expect(tab.getAttribute('aria-selected')).toBe('false')
    expect(tab.textContent).toBe('User3')
    await user.click(tab)
    const matches = screen.getByRole('tabpanel', { name: /^User/ })
    expect(listed(matches)).toHaveLength(3)
    expect(within(matches).getByRole('status').textContent).toBe('3 patches')
  })

  it('finds a user patch by its sample’s tags in the Library, and shows them', async () => {
    const device = patchesDevice()
    const tabs = await renderPatches({ device })
    await userPatchesLoaded(tabs)
    const kick = (await device.library.list()).find((sample) => sample.name === 'KICK')!
    await device.library.update(kick.id, { tags: ['dusty'] })
    cleanup()
    await userPatchesLoaded(await renderPatches({ device }))
    await userEvent
      .setup()
      .type(screen.getByRole('searchbox', { name: 'Search patches and tags' }), 'dusty')
    await waitFor(() => expect(listed()).toHaveLength(1))
    expect(listed()[0]!.textContent).toContain('KICK.wav')
    expect(listed()[0]!.textContent).toContain('dusty')
  })

  it('searches every bank, counting the matches on each bank tab', async () => {
    await renderPatches({ withCard: false })
    const user = userEvent.setup()
    const banks = screen.getByRole('tablist', { name: 'Patch banks' })
    const dx7 = within(banks).getByRole('tab', { name: /^DX7/ })
    await user.click(dx7)
    const search = screen.getByRole('searchbox', { name: 'Search patches and tags' })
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

  it('opens the sample editor on a user patch', async () => {
    await userPatchesLoaded(await renderPatches())
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'KICK.wav' }))
    expect(screen.getByRole('region', { name: 'KICK.wav' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Edit sample' }))
    const editor = screen.getByRole('dialog', { name: 'KICK.wav' })
    expect(within(editor).getByRole('tab', { name: 'Trim and tune' })).toBeTruthy()
    expect(within(editor).getByRole('tab', { name: 'Edit audio' })).toBeTruthy()
    await user.click(within(editor).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit sample' }))
  })

  it('opens a patch’s editor on a double-click of its name, and returns focus to its row', async () => {
    await renderPatches()
    const user = userEvent.setup()
    const row = (name: string) =>
      within(screen.getByRole('list', { name: 'Patches' })).getByRole('button', { name })
    await user.dblClick(row('DX7 BRASS 1'))
    expect(window.location.search).toBe('?edit=128')
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'DX7 BRASS 1' }))
    await backToPatches(user)
    expect(document.activeElement).toBe(row('DX7 BRASS 1'))

    // The name over the list does the same.
    const shown = screen.getByRole('heading', { name: 'DX7 BRASS 1' })
    await user.dblClick(within(shown).getByText('DX7 BRASS 1'))
    expect(window.location.search).toBe('?edit=128')
    await backToPatches(user)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit sound' }))

    // One with no settings is only shown, and a user patch opens its sample.
    await user.dblClick(row('dpwe piano'))
    expect(window.location.search).toBe('')
    expect(screen.getByRole('heading', { name: 'dpwe piano' })).toBeTruthy()
    await userPatchesLoaded(screen.getByRole('tablist', { name: 'Patch banks' }))
    await user.click(userTab())
    await user.dblClick(row('KICK.wav'))
    expect(await screen.findByRole('dialog', { name: 'KICK.wav' })).toBeTruthy()
  })

  it('renames a patch in its editor, from the keyboard, and shows the name in the list', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await openDetails(user, 'Juno A13 Trumpet')
    const heading = (name: string) => screen.getByRole('heading', { level: 2, name })
    const pencil = (name: string) => screen.getByRole('button', { name: `Rename ${name}` })
    const field = () => screen.getByRole('textbox', { name: 'Patch name' }) as HTMLInputElement

    pencil('Juno A13 Trumpet').focus()
    await user.keyboard('{Enter}')
    expect(document.activeElement).toBe(field())
    // The name is selected, so typing replaces it; its letters play nothing.
    await user.keyboard('Lead{Enter}')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(heading('Lead')).toBeTruthy()
    expect(document.activeElement).toBe(pencil('Lead'))

    // Escape leaves it as it was, and going elsewhere keeps what was typed.
    await user.keyboard('{Enter}Nope{Escape}')
    expect(document.activeElement).toBe(pencil('Lead'))
    await user.dblClick(within(heading('Lead')).getByText('Lead'))
    await user.clear(field())
    await user.type(field(), 'Solo')
    await user.click(screen.getByRole('button', { name: 'Next patch' }))
    await user.click(screen.getByRole('button', { name: 'Previous patch' }))
    expect(heading('Solo')).toBeTruthy()

    await backToPatches(user)
    const list = screen.getByRole('list', { name: 'Patches' })
    expect(within(list).getByRole('button', { name: 'Solo' })).toBeTruthy()
    expect(within(list).queryByRole('button', { name: 'Juno A13 Trumpet' })).toBeNull()
    expect(
      screen.getByText('Juno-106 · No. 2 · On the MD-7: Juno A13 Trumpet · Edited'),
    ).toBeTruthy()

    // Nothing can't be saved: Enter waits for a name, and leaving keeps the one it had.
    await user.click(screen.getByRole('button', { name: 'Edit sound' }))
    await user.click(pencil('Solo'))
    await user.clear(field())
    await user.keyboard(' {Enter}')
    expect(document.activeElement).toBe(field())
    expect(field().getAttribute('aria-invalid')).toBe('true')
    await user.tab()
    expect(heading('Solo')).toBeTruthy()

    // The factory's name is there to type again.
    await user.click(pencil('Solo'))
    await user.keyboard('Juno A13 Trumpet{Enter}')
    expect(heading('Juno A13 Trumpet')).toBeTruthy()
    await backToPatches(user)
    expect(screen.queryByText(/On the MD-7:/)).toBeNull()
  })

  it('counts a new name as an edit, which Reset takes back with the settings', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await openDetails(user, 'Juno A13 Trumpet')
    const heading = (name: string) => screen.getByRole('heading', { level: 2, name })
    const rename = async (from: string, to: string) => {
      await user.click(screen.getByRole('button', { name: `Rename ${from}` }))
      await user.keyboard(`${to}{Enter}`)
    }
    const save = screen.getByRole('button', { name: 'Save to MD-7' })
    const cutoff = () =>
      within(screen.getByRole('group', { name: 'VCF' })).getByRole('slider', {
        name: 'Cutoff',
      }) as HTMLInputElement
    const factory = cutoff().value
    expect(screen.queryByText(/Edited/)).toBeNull()

    await rename('Juno A13 Trumpet', 'Lead')
    expect(screen.getByText('Juno-106 · No. 2 · Edited')).toBeTruthy()
    // The MD-7 has nowhere to keep a name, so Save stays off and says why.
    expect(save.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(save.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Renamed in this browser only',
    )
    await backToPatches(user)
    const row = within(screen.getByRole('list', { name: 'Patches' }))
      .getByRole('button', { name: 'Lead' })
      .closest('li')!
    expect(within(row).getByText('Edited')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Edit sound' }))
    fireEvent.change(cutoff(), { target: { value: '9' } })
    const edited = cutoff().value
    expect(edited).not.toBe(factory)
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(heading('Juno A13 Trumpet')).toBeTruthy()
    expect(cutoff().value).toBe(factory)
    expect(screen.queryByText(/Edited/)).toBeNull()

    // Opening the name and leaving it alone changes nothing, so the reset can still be undone.
    await rename('Juno A13 Trumpet', 'Juno A13 Trumpet')
    await user.click(screen.getByRole('button', { name: 'Undo reset' }))
    expect(heading('Lead')).toBeTruthy()
    expect(cutoff().value).toBe(edited)

    // A name given after a reset is a new edit, with nothing to undo.
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    await rename('Juno A13 Trumpet', 'Solo')
    expect(screen.queryByRole('button', { name: 'Undo reset' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(heading('Juno A13 Trumpet')).toBeTruthy()
  })

  it('shows the picked patch over the list, and opens a Juno patch’s settings', async () => {
    await renderPatches()
    const user = userEvent.setup()
    // The keyboard's first patch is there until another is picked.
    expect(screen.getByRole('region', { name: 'Juno A11 Brass Set 1' })).toBeTruthy()
    const trumpet = screen.getByRole('button', { name: 'Juno A13 Trumpet' })
    expect(trumpet.getAttribute('aria-current')).toBeNull()
    trumpet.focus()
    await user.keyboard('{Enter}')
    expect(trumpet.getAttribute('aria-current')).toBe('true')
    expect(document.activeElement).toBe(trumpet)
    expect(screen.queryByRole('region', { name: /^Settings of/ })).toBeNull()
    expect(
      within(screen.getByRole('region', { name: 'Juno A13 Trumpet' })).getByText(
        'Juno-106 · No. 2',
      ),
    ).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Juno A11 Brass Set 1' }))
    expect(trumpet.getAttribute('aria-current')).toBeNull()
    const edit = screen.getByRole('button', { name: 'Edit sound' })
    expect(edit.getAttribute('aria-haspopup')).toBeNull()
    edit.focus()
    await user.keyboard('{Enter}')
    expect(window.location.search).toBe('?edit=0')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('tablist', { name: 'Patch banks' })).toBeNull()
    const editor = screen.getByRole('region', { name: 'Juno A11 Brass Set 1' })
    // As on a new page, focus is on its heading.
    expect(document.activeElement).toBe(
      within(editor).getByRole('heading', { name: 'Juno A11 Brass Set 1' }),
    )
    const panel = within(editor).getByRole('region', {
      name: 'Settings of Juno A11 Brass Set 1',
    })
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
    const position = (label: string) =>
      within(within(panel).getByRole('radiogroup', { name: label })).getByRole<HTMLInputElement>(
        'radio',
        { checked: true },
      ).labels?.[0].textContent
    expect(position('Range')).toBe('16′')
    expect(position('Chorus')).toBe('I')
    // Faders are native sliders, each named and open to change.
    const sliders = within(panel).getAllByRole<HTMLInputElement>('slider')
    expect(sliders).toHaveLength(16)
    for (const slider of sliders) {
      expect(slider.disabled).toBe(false)
      expect(slider.labels?.[0].textContent).toBeTruthy()
    }
    const attack = within(within(panel).getByRole('group', { name: 'ENV' })).getByRole('slider', {
      name: 'Attack',
    })
    expect(attack.getAttribute('aria-valuetext')).toBe('30 ms')

    await backToPatches(user)
    expect(window.location.search).toBe('')
    expect(screen.queryByRole('region', { name: /^Settings of/ })).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit sound' }))
  })

  it('plays each typed note once from the editor, and steps to the next patch there', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    const loads = device.synth.patches.length
    await user.keyboard('{a>}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    await user.keyboard('{/a}')
    expect(device.synth.patches.length).toBe(loads + 1)

    const entries = window.history.length
    const next = screen.getByRole('button', { name: 'Next patch' })
    next.focus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('region', { name: 'Settings of DX7 BRASS 2' })).toBeTruthy()
    expect(window.location.search).toBe('?edit=129')
    expect(document.activeElement).toBe(next)
    // The first patch before Juno's comes round from the last with settings, past the piano.
    for (let i = 0; i < 2; i++) {
      await user.click(screen.getByRole('button', { name: 'Previous patch' }))
    }
    expect(screen.getByRole('region', { name: /^Settings of Juno B88/ })).toBeTruthy()
    // One Back, however many were stepped through.
    expect(window.history.length).toBe(entries)
    await backToPatches(user)
    expect(window.location.search).toBe('')
  })

  it('opens a patch’s editor from its address, and the list from one it can’t edit', async () => {
    const open = (address: string) => {
      window.history.replaceState(null, '', address)
      render(
        <DeviceProvider device={patchesDevice()}>
          <App />
        </DeviceProvider>,
      )
    }
    open('/patches?edit=135')
    await screen.findByRole('region', { name: 'Settings of DX7 PIANO 1' }, { timeout: 10_000 })
    // Nothing to go back to, so Back shows the list in its place.
    await backToPatches(userEvent.setup())
    expect(screen.getByRole('region', { name: 'DX7 PIANO 1' })).toBeTruthy()
    for (const address of ['/patches?edit=256', '/patches?edit=9999', '/patches?edit=x']) {
      cleanup()
      open(address)
      await screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
    }
  })

  it('steps through the listed patches, round the ends, saying which it reached', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await user.type(screen.getByRole('searchbox'), 'brass')
    const names = listed().map((row) =>
      within(row)
        .getAllByRole('button', { name: /^Play / })[0]
        .getAttribute('aria-label')!,
    )
    expect(names.length).toBeGreaterThan(1)
    const shown = (name: string) => screen.getByRole('region', { name: name.replace('Play ', '') })
    const previous = screen.getByRole('button', { name: 'Previous patch' })
    previous.focus()
    await user.keyboard('{Enter}')
    expect(shown(names.at(-1)!)).toBeTruthy()
    expect(
      screen
        .getAllByRole('status')
        .some((status) => status.textContent?.startsWith(names.at(-1)!.replace('Play ', ''))),
    ).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Next patch' }))
    expect(shown(names[0])).toBeTruthy()

    // From a patch the list has lost, next starts at its top.
    await user.clear(screen.getByRole('searchbox'))
    await user.type(screen.getByRole('searchbox'), 'trumpet')
    await user.click(screen.getByRole('button', { name: 'Next patch' }))
    expect(screen.getByRole('region', { name: 'Juno A13 Trumpet' })).toBeTruthy()
  })

  it('plays the next patch only if one was playing', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    const next = screen.getByRole('button', { name: 'Next patch' })
    await user.click(next)
    expect(device.synth.patches).toEqual([])
    await user.click(screen.getByRole('button', { name: 'Play Juno A12 Brass Swell' }))
    await waitFor(() => expect(device.synth.patches).toHaveLength(1))
    await user.click(next)
    await waitFor(() => expect(device.synth.patches.at(-1)).toBe(junoToAmy(junoFactoryPatch(2))))
  })

  it('redraws the wave as the patch is edited', async () => {
    vi.stubGlobal('matchMedia', stillMotion)
    await renderPatches()
    await openDetails(userEvent.setup(), 'Juno A11 Brass Set 1')
    const wave = () =>
      screen
        .getByRole('region', { name: 'Juno A11 Brass Set 1' })
        .querySelector('div[aria-hidden] svg path')!
        .getAttribute('d')
    const before = wave()
    const vcf = within(screen.getByRole('group', { name: 'VCF' }))
    fireEvent.change(vcf.getByRole('slider', { name: 'Cutoff' }), { target: { value: '9' } })
    expect(wave()).not.toBe(before)
    vi.unstubAllGlobals()
  })

  it('moves the wave with the sound, then rests on the patch’s own', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const wave = () =>
      screen
        .getByRole('region', { name: 'Juno A11 Brass Set 1' })
        .querySelector('svg path')!
        .getAttribute('d')
    const height = () => {
      const ys = [...wave()!.matchAll(/ ([\d.]+)/g)].map((match) => Number(match[1]))
      return Math.max(...ys) - Math.min(...ys)
    }
    // At rest it drifts, at its full height.
    const resting = wave()
    await waitFor(() => expect(wave()).not.toBe(resting))
    expect(height()).toBeGreaterThan(60)
    // The fake synth's steady output draws a flat line.
    device.synth.output = 0.2
    act(() => device.synth.noteOn(60))
    await waitFor(() => expect(height()).toBeLessThan(5))
    device.synth.output = 0
    await waitFor(() => expect(height()).toBeGreaterThan(60), { timeout: 5000 })
  })

  it('keeps the wave still when reduced motion is asked for', async () => {
    vi.stubGlobal('matchMedia', stillMotion)
    const device = patchesDevice()
    await renderPatches({ device })
    const wave = screen
      .getByRole('region', { name: 'Juno A11 Brass Set 1' })
      .querySelector('svg path')!
    const still = wave.getAttribute('d')
    expect(still).toBeTruthy()
    const read = vi.spyOn(device.synth, 'readOutput')
    act(() => device.synth.noteOn(60))
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(read).not.toHaveBeenCalled()
    expect(wave.getAttribute('d')).toBe(still)
    vi.unstubAllGlobals()
  })

  it('stars the shown patch, and shows a patch played from the list', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Play DX7 BRASS 1' }))
    const shown = within(screen.getByRole('region', { name: 'DX7 BRASS 1' }))
    await waitFor(() => expect(device.synth.patches.at(-1)).toBe(factoryWire('DX7 BRASS 1')))
    const star = shown.getByRole('button', { name: 'Favourite' })
    await user.click(star)
    await waitFor(() => expect(star.getAttribute('aria-pressed')).toBe('true'))
    expect(
      screen.getByRole('button', { name: 'Favourite DX7 BRASS 1' }).getAttribute('aria-pressed'),
    ).toBe('true')
    // It stays, with its star, while the list is searched for something else.
    await user.type(screen.getByRole('searchbox'), 'piano')
    expect(star.isConnected).toBe(true)
    expect(star.getAttribute('aria-pressed')).toBe('true')
  })

  it('lays out a DX7 patch’s algorithm, levels, one operator, and a strip of the rest', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    const panel = screen.getByRole('region', { name: 'Settings of DX7 BRASS 1' })
    const inside = (role: string, name: string) => within(within(panel).getByRole(role, { name }))
    const value = (role: string, label: string, knob: string) =>
      inside(role, label).getByRole('slider', { name: knob }).getAttribute('aria-valuetext')
    const algorithm = inside('group', 'Algorithm 22')
    expect(value('group', 'Algorithm 22', 'Feedback')).toBe('7')
    // Every operator's level is there at once.
    const levels = within(algorithm.getByRole('list', { name: 'Operator levels' }))
    expect(levels.getAllByRole<HTMLInputElement>('slider').map((level) => level.value)).toEqual([
      '98',
      '86',
      '99',
      '99',
      '98',
      '82',
    ])
    // The diagram says in words what it draws.
    expect(
      within(panel).getByRole('img', {
        name:
          'Algorithm 22. Operators 1, 3, 4 and 5 are heard. Operator 2 modulates 1. ' +
          'Operator 6 modulates 3, 4 and 5. Operator 6 feeds back into itself.',
      }),
    ).toBeTruthy()
    const operator = inside('tabpanel', 'Op 1')
    expect(operator.getByRole('heading', { name: 'Operator 1' })).toBeTruthy()
    expect(operator.getByText('Carrier')).toBeTruthy()
    expect(operator.getByText('0.50×')).toBeTruthy()
    expect(value('tabpanel', 'Op 1', 'Detune')).toBe('+7')
    expect(value('tabpanel', 'Op 1', 'Amp mod')).toBe('0')
    const number = (tab: string, name: string) =>
      inside('tabpanel', tab).getByRole<HTMLInputElement>('spinbutton', { name }).value
    expect([1, 2, 3, 4].map((step) => number('Op 1', `Level ${step}`))).toEqual([
      '99',
      '88',
      '96',
      '0',
    ])

    // The strip shows one of its tabs, and only that one can be reached.
    expect(
      (inside('tabpanel', 'LFO').getByRole('combobox', { name: 'Wave' }) as HTMLSelectElement)
        .selectedOptions[0].textContent,
    ).toBe('Sine')
    expect(value('tabpanel', 'LFO', 'Speed')).toBe('37')
    expect(within(panel).queryByRole('tabpanel', { name: 'Pitch envelope' })).toBeNull()
    within(panel).getByRole('tab', { name: 'LFO' }).focus()
    await user.keyboard('{ArrowRight}')
    expect(number('Pitch envelope', 'Level 1')).toBe('50')
    expect(within(panel).queryByRole('tabpanel', { name: 'LFO' })).toBeNull()
    await user.keyboard('{End}')
    // What the MD-7 leaves out can be changed, and says it won’t be heard.
    const unused = inside('tabpanel', 'Not played by the MD-7')
    for (const name of ['Operator 1', 'Whole patch']) {
      const described = unused.getByRole('group', { name }).getAttribute('aria-describedby') ?? ''
      expect(document.getElementById(described)?.textContent).toMatch(
        /don’t change what you hear\.$/,
      )
    }
  })

  it('types and steps an envelope’s numbers, keeping to 0 to 99', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    const operator = within(screen.getByRole('tabpanel', { name: 'Op 1' }))
    const rate = operator.getByRole<HTMLInputElement>('spinbutton', { name: 'Rate 1' })
    const saved = () => {
      const hex = device.patchMeta.items.get(128)?.dx7
      return hex === undefined ? undefined : dx7FromHex(hex)?.operators[0].envelope.rates[0]
    }
    await user.clear(rate)
    // Empty isn't a value yet, so nothing is saved.
    expect(rate.value).toBe('')
    expect(saved()).toBeUndefined()
    await user.type(rate, '45')
    await waitFor(() => expect(saved()).toBe(45))
    // A third digit is out of range: it isn't saved, and leaving puts back what is.
    await user.type(rate, '6')
    expect(rate.value).toBe('456')
    await user.tab()
    expect(rate.value).toBe('45')
    expect(saved()).toBe(45)
  })

  it('edits a DX7 patch from the keyboard, saves it and plays the edit', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    await focusKeys()
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    const panel = screen.getByRole('region', { name: 'Settings of DX7 BRASS 1' })

    // The algorithm picker opens on the one chosen, and is one tab stop moved with the arrow keys,
    // Home and End.
    const change = within(panel).getByRole('button', { name: 'Change algorithm' })
    expect(change.getAttribute('aria-expanded')).toBe('false')
    change.focus()
    await user.keyboard('{Enter}')
    const picker = within(panel).getByRole('radiogroup', { name: 'Algorithm' })
    const algorithms = within(picker).getAllByRole<HTMLInputElement>('radio')
    expect(algorithms).toHaveLength(32)
    expect(algorithms[21].checked).toBe(true)
    expect(document.activeElement).toBe(algorithms[21])
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(algorithms[22])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(algorithms[31])
    await user.keyboard('{Home}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}')
    expect(document.activeElement).toBe(algorithms[4])
    expect(algorithms[4].checked).toBe(true)
    // Enter keeps it and closes, with focus back on the button.
    await user.keyboard('{Enter}')
    expect(within(panel).queryByRole('radiogroup', { name: 'Algorithm' })).toBeNull()
    expect(document.activeElement).toBe(change)
    expect(within(panel).getByRole('img', { name: /^Algorithm 5\./ })).toBeTruthy()

    // The operators are tabs, one tab stop moved the same way.
    const tabs = within(panel).getByRole('tablist', { name: 'Operators' })
    const operator = (number: number) => within(tabs).getByRole('tab', { name: `Op ${number}` })
    operator(1).focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(operator(2))
    expect(operator(2).getAttribute('aria-selected')).toBe('true')
    expect(operator(2).textContent).toBe('2')
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(operator(6))
    // The number by a level does the same, marks its row, and leaves the arrow keys on the tabs.
    const rows = within(within(panel).getByRole('list', { name: 'Operator levels' })).getAllByRole(
      'listitem',
    )
    const marked = () => rows.flatMap((row, i) => (row.matches('.bg-raised-hover') ? [i + 1] : []))
    expect(marked()).toEqual([6])
    await user.click(within(rows[3]).getByText('4'))
    expect(document.activeElement).toBe(operator(4))
    expect(operator(4).getAttribute('aria-selected')).toBe('true')
    expect(within(panel).getByRole('heading', { name: 'Operator 4' })).toBeTruthy()
    expect(marked()).toEqual([4])
    // So does its box in the diagram.
    await user.click(within(panel).getByRole('button', { name: 'Op 2', hidden: true }))
    expect(document.activeElement).toBe(operator(2))
    expect(marked()).toEqual([2])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(operator(1))
    expect(marked()).toEqual([1])

    const coarse = within(panel).getByRole('slider', { name: 'Coarse' })
    fireEvent.change(coarse, { target: { value: '3' } })
    // The frequency the knob sets is its description.
    const described = coarse.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(described)?.textContent).toBe('3.00×')

    const factory = dx7FactoryVoice(128)
    const edited = {
      ...factory,
      algorithm: 5,
      operators: factory.operators.map((op, i) => (i === 0 ? { ...op, coarse: 3 } : op)),
    }
    await waitFor(() => expect(device.patchMeta.items.get(128)?.dx7).toBe(dx7ToHex(edited)))
    expect(screen.getByText('DX7 · No. 128 · Edited')).toBeTruthy()

    screen.getByRole('button', { name: 'Key C4' }).focus()
    await user.keyboard('{ >}')
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    expect(device.synth.patches).toEqual([dx7ToAmy(edited)])
    await user.keyboard('{/ }')

    // The next Play has the next change.
    fireEvent.change(within(panel).getByRole('slider', { name: 'Operator 1 level' }), {
      target: { value: '60' },
    })
    await backToPatches(user)
    await user.click(screen.getByRole('button', { name: 'Play DX7 BRASS 1' }))
    const quieter = {
      ...edited,
      operators: edited.operators.map((op, i) => (i === 0 ? { ...op, outputLevel: 60 } : op)),
    }
    await waitFor(() => expect(device.synth.patches.at(-1)).toBe(dx7ToAmy(quieter)))
  })

  it('chooses a DX7 algorithm with a click, which closes the picker', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await openDetails(user, 'DX7 BRASS 1')
    const panel = screen.getByRole('region', { name: 'Settings of DX7 BRASS 1' })
    const change = within(panel).getByRole('button', { name: 'Change algorithm' })
    await user.click(change)
    await user.click(within(panel).getByRole('radio', { name: '7' }))
    expect(within(panel).getByRole('group', { name: 'Algorithm 7' })).toBeTruthy()
    expect(within(panel).queryByRole('radiogroup', { name: 'Algorithm' })).toBeNull()
    expect(document.activeElement).toBe(change)
  })

  it('shows a saved DX7 edit again, resets it at once, and takes that back', async () => {
    const device = patchesDevice()
    device.patchMeta.items.set(128, {
      index: 128,
      favourite: false,
      tags: [],
      dx7: dx7ToHex({ ...dx7FactoryVoice(128), algorithm: 5 }),
    })
    await renderPatches({ device })
    const user = userEvent.setup()
    await screen.findByText('Edited')
    await openDetails(user, 'DX7 BRASS 1')
    const panel = screen.getByRole('region', { name: 'Settings of DX7 BRASS 1' })
    const algorithm = (number: number) =>
      within(panel).getByRole('group', { name: `Algorithm ${number}` })
    expect(algorithm(5)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Reset' }))
    expect(algorithm(22)).toBeTruthy()
    await waitFor(() => expect(device.patchMeta.items.get(128)?.dx7).toBeUndefined())
    await user.click(screen.getByRole('button', { name: 'Undo reset' }))
    expect(algorithm(5)).toBeTruthy()
  })

  it('tags the shown patch from the button beside its number', async () => {
    await renderPatches()
    const user = userEvent.setup()
    const shown = within(screen.getByRole('region', { name: 'Juno A11 Brass Set 1' }))
    const tag = shown.getByRole('button', { name: 'Tag Juno A11 Brass Set 1' })
    tag.focus()
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog', { name: 'Tags for Juno A11 Brass Set 1' })
    const field = within(dialog).getByRole('textbox', { name: 'New tag' })
    expect(document.activeElement).toBe(field)
    await user.type(field, 'warm, horns{Enter}')
    const tags = async (expected: string[]) =>
      waitFor(() =>
        expect(
          within(screen.getByRole('list', { name: 'Tags for Juno A11 Brass Set 1' }))
            .getAllByRole('listitem')
            .map((item) => item.textContent),
        ).toEqual(expected),
      )
    await tags(['warm', 'horns'])
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(shown.getByRole('button', { name: 'Take warm off Juno A11 Brass Set 1' }))
    await tags(['horns'])
  })

  it('has no settings view for the piano and AMYboard patches', async () => {
    await renderPatches()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'amyboard default' }))
    const edit = screen.getByRole('button', { name: 'Edit' })
    expect(edit.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(edit.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'No settings to edit',
    )
    expect(screen.getByRole('button', { name: 'Tag amyboard default' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'dpwe piano' }))
    expect(screen.queryByRole('button', { name: 'Edit sound' })).toBeNull()
  })

  it('stars a user patch’s sample, the same star as on the Samples screen', async () => {
    await userPatchesLoaded(await renderPatches())
    const user = userEvent.setup()
    const star = screen.getByRole('button', { name: 'Favourite KICK.wav' })
    await user.click(star)
    await waitFor(() => expect(star.getAttribute('aria-pressed')).toBe('true'))
    await user.click(screen.getByRole('switch', { name: 'Favourites only' }))
    expect(listed().map((item) => item.textContent)).toEqual([expect.stringMatching(/^258/)])
  })

  it('plays a user patch’s sample across the keys, a voice for each', async () => {
    const device = patchesDevice()
    await userPatchesLoaded(await renderPatches({ device }))
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'KICK.wav' }))
    const box = within(screen.getByRole('region', { name: 'KICK.wav' }))
    box.getByRole('button', { name: 'Key C4' }).focus()
    await user.keyboard('{a>}')
    const voices = () => device.audio.flatMap((audio) => audio.sources)
    await waitFor(() => expect(voices()).toHaveLength(1))
    await user.keyboard('{k>}')
    await waitFor(() => expect(voices()).toHaveLength(2))
    const [low, high] = voices()
    expect(high.playbackRate.value / low.playbackRate.value).toBeCloseTo(2)
    expect([low.stopped, high.stopped]).toEqual([false, false])
    await user.keyboard('{/a}')
    expect([low.stopped, high.stopped]).toEqual([true, false])
    await user.keyboard('{/k}')
    expect(high.stopped).toBe(true)
    // The patch synth stays out of it.
    expect(device.synth.notes).toEqual([])
  })

  it('says why a user patch’s sample can’t be played on the keys', async () => {
    const device = patchesDevice()
    device.webAudio = false
    await userPatchesLoaded(await renderPatches({ device }))
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'KICK.wav' }))
    screen.getByRole('button', { name: 'Key C4' }).focus()
    await user.keyboard('{ >}')
    expect(await screen.findByRole('alert')).toBeTruthy()
    await user.keyboard('{/ }')
  })

  it('ends a held note when another patch is shown', async () => {
    const device = patchesDevice()
    await renderPatches({ device })
    const key = screen.getByRole('button', { name: 'Key C4' })
    fireEvent.keyDown(key, { code: 'KeyA' })
    await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
    fireEvent.click(screen.getByRole('button', { name: 'Next patch' }))
    expect(device.synth.sounding.size).toBe(0)
  })

  it('asks for a set on the User tab when none is active', async () => {
    await renderPatches({ withCard: false })
    const user = userEvent.setup()
    // A first visit comes with a set, so there is none only once it's deleted.
    await user.click(screen.getByRole('link', { name: 'Home' }))
    await user.click(await screen.findByRole('button', { name: 'Actions for My first set' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Delete set' }))
    await screen.findByText(/^No sets yet\. Make a new one/)
    await user.click(screen.getByRole('link', { name: 'Synth' }))
    await screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
    expect(screen.getByText(/Choose a set to list your user patches/)).toBeTruthy()
    expect(userTab().textContent).toBe('User')
    await user.click(userTab())
    const panel = await screen.findByRole('tabpanel', { name: /^User/ })
    expect(within(panel).getByText(/^Choose or make a set to use this screen/)).toBeTruthy()
    expect(within(panel).getByRole('link', { name: 'Go to Home' })).toBeTruthy()
  })

  describe('the keyboard’s output', () => {
    /** What went to the MD-7, leaving out the Synth screen asking for its settings. */
    const sent = (device: ReturnType<typeof patchesDevice>) =>
      device.midi.sent
        .map((bytes) => [...bytes])
        .filter((bytes) => bytes[1] !== 119 && bytes[0] !== 0xf0)

    /** `capabilities` gives it firmware that answers SysEx: 128 plays edits from memory. */
    async function openWithMd7(capabilities?: number) {
      const device = patchesDevice({ withMd7: true })
      const unit =
        capabilities === undefined ? null : giveCard(device.md7, { capabilities, delayMs: 0 })
      // A device that listens isn't recorded, so what it hears is kept here too.
      const { receive } = device.md7
      if (unit) {
        device.md7.receive = (bytes) => {
          device.midi.sent.push(bytes)
          receive?.(bytes)
        }
      }
      await renderPatches({ device })
      const keyboard = await focusKeys()
      const md7 = await within(keyboard).findByRole('radio', { name: 'MD-7' })
      const browser = within(keyboard).getByRole('radio', { name: 'Browser' })
      return { device, unit, keyboard, md7, browser, user: userEvent.setup() }
    }

    it('is a connected MD-7 until the browser is chosen', async () => {
      const { device, keyboard, md7, browser, user } = await openWithMd7()
      expect(within(keyboard).getByRole('radiogroup', { name: 'Play on' })).toBeTruthy()
      expect((md7 as HTMLInputElement).checked).toBe(true)

      await user.click(browser)
      device.midi.sent.length = 0
      within(keyboard).getByRole('button', { name: 'Key C4' }).focus()
      await user.keyboard('{a>}')
      await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
      await user.keyboard('{/a}')
      expect(sent(device)).toEqual([])

      browser.focus()
      await user.keyboard('{ArrowRight}')
      expect(document.activeElement).toBe(md7)
      expect((md7 as HTMLInputElement).checked).toBe(true)
      await user.keyboard('{Home}')
      expect(document.activeElement).toBe(browser)
      await user.keyboard('{End}')
      expect(document.activeElement).toBe(md7)
    })

    it('loads the patch on the MD-7 once, then sends it the notes', async () => {
      const { device, keyboard, md7, user } = await openWithMd7()
      await user.click(md7)
      await waitFor(() =>
        expect(sent(device)).toEqual([
          [0xb0, 0, 0],
          [0xc0, 0],
        ]),
      )
      within(keyboard).getByRole('button', { name: 'Key C4' }).focus()
      device.midi.sent.length = 0
      await user.keyboard('{a>}')
      await waitFor(() => expect(sent(device)).toEqual([[0x90, 60, 100]]))
      await user.keyboard('{/a}')
      expect(sent(device)).toEqual([
        [0x90, 60, 100],
        [0x80, 60, 0],
      ])
      expect(device.synth.notes).toEqual([])

      // Choosing another patch loads it: DX7 BRASS 1 is 128, the second bank's first.
      device.midi.sent.length = 0
      await openDetails(user, 'DX7 BRASS 1')
      await waitFor(() => expect(sent(device)).toContainEqual([0xc0, 0]))
      expect(sent(device)).toContainEqual([0xb0, 0, 1])
    })

    it('loads the patch again after another is picked on the MD-7', async () => {
      const { device, keyboard, md7, user } = await openWithMd7()
      await user.click(md7)
      await waitFor(() => expect(sent(device)).toHaveLength(2))
      act(() => device.md7.emit(0xc0, 5))
      within(keyboard).getByRole('button', { name: 'Key C4' }).focus()
      device.midi.sent.length = 0
      await user.keyboard('{a>}')
      await waitFor(() =>
        expect(sent(device)).toEqual([
          [0xb0, 0, 0],
          [0xc0, 0],
          [0x90, 60, 100],
        ]),
      )
      await user.keyboard('{/a}')
    })

    it('ends the MD-7’s held notes when the output changes or the screen goes', async () => {
      const { device, keyboard, md7, browser, user } = await openWithMd7()
      const c = within(keyboard).getByRole('button', { name: 'Key C4' })
      const on = [0x90, 60, 100]
      const off = [0x80, 60, 0]
      await user.click(md7)
      fireEvent.keyDown(c, { code: 'KeyA' })
      await waitFor(() => expect(sent(device)).toContainEqual(on))
      // A click, with the computer key still down.
      fireEvent.click(browser)
      expect(sent(device).at(-1)).toEqual(off)
      expect(c.hasAttribute('data-held')).toBe(false)
      fireEvent.keyUp(c, { code: 'KeyA' })

      await user.click(md7)
      device.midi.sent.length = 0
      fireEvent.keyDown(c, { code: 'KeyA' })
      await waitFor(() => expect(sent(device)).toContainEqual(on))
      await user.click(screen.getByRole('link', { name: 'Home' }))
      await waitFor(() => expect(sent(device).at(-1)).toEqual(off))
    })

    it('loads each patch stepped to in the box once, and plays it there', async () => {
      const { device, md7, user } = await openWithMd7()
      await user.click(md7)
      await waitFor(() => expect(sent(device)).toHaveLength(2))
      device.midi.sent.length = 0
      await user.click(screen.getByRole('button', { name: 'Next patch' }))
      await waitFor(() =>
        expect(sent(device)).toEqual([
          [0xb0, 0, 0],
          [0xc0, 1],
        ]),
      )
      await user.click(screen.getByRole('button', { name: 'Play Juno A12 Brass Swell' }))
      await waitFor(() => expect(sent(device)[2]).toEqual([0x90, 48, 100]))
      expect(device.synth.patches).toEqual([])
      // Changing where it plays ends it.
      await user.click(screen.getByRole('radio', { name: 'Browser' }))
      expect(sent(device).at(-1)?.[0]).toBe(0x80)
      expect(screen.getByRole('button', { name: 'Play Juno A12 Brass Swell' })).toBeTruthy()

      // Synth keeps the choice while other screens are open.
      await user.click(screen.getByRole('radio', { name: 'MD-7' }))
      await user.click(screen.getByRole('link', { name: 'Home' }))
      await user.click(screen.getByRole('link', { name: 'Synth' }))
      await focusKeys()
      expect(screen.getByRole<HTMLInputElement>('radio', { name: 'MD-7' }).checked).toBe(true)
    })

    it('plays an edit on the MD-7 as it’s made, from its own keys too', async () => {
      const { device, unit, user } = await openWithMd7(128)
      await waitFor(() =>
        expect(unit!.livePatch).toEqual({ patch: 0, text: factoryWire('Juno A11 Brass Set 1') }),
      )
      await openDetails(user, 'Juno A11 Brass Set 1')
      device.midi.sent.length = 0
      await user.click(screen.getByRole('radio', { name: '4′' }))
      const edited = junoToAmy({ ...junoFactoryPatch(0), range: 4 })
      await waitFor(() => expect(unit!.livePatch).toEqual({ patch: 0, text: edited }))
      // It has the patch loaded, and takes up the edit by itself.
      expect(sent(device)).toEqual([])

      await user.keyboard('{a>}')
      await waitFor(() => expect(sent(device)).toEqual([[0x90, 60, 100]]))
      await user.keyboard('{/a}')
      expect(device.synth.notes).toEqual([])
      expect(
        screen.getAllByText(/^Play and the keys sound .* as you make them/).length,
      ).toBeGreaterThan(0)
    })

    it('plays a patch being edited in the browser when the MD-7 can’t play the edit', async () => {
      const { device, md7, user } = await openWithMd7()
      await user.click(md7)
      await openDetails(user, 'DX7 BRASS 1')
      screen.getByRole('button', { name: 'Key C4' }).focus()
      await user.keyboard('{a>}')
      await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
      expect(device.synth.patches).toEqual([factoryWire('DX7 BRASS 1')])
      await user.keyboard('{/a}')
      expect(sent(device).filter(([status]) => status === 0x90)).toEqual([])
    })

    it('goes, and the browser plays again, when the MD-7 is unplugged', async () => {
      const { device, keyboard, md7, user } = await openWithMd7()
      await user.click(md7)
      act(() => device.md7.disconnect())
      expect(within(keyboard).queryByRole('radiogroup')).toBeNull()
      within(keyboard).getByRole('button', { name: 'Key C4' }).focus()
      await user.keyboard('{a>}')
      await waitFor(() => expect([...device.synth.sounding]).toEqual([60]))
      await user.keyboard('{/a}')
    })
  })
})
