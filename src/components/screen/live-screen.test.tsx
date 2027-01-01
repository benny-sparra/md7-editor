import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { demoTree, drumLooperTree, midiTree, sequencerTree, settingsTree } from '@/lib/screen/demo'
import { SCREEN_HEIGHT, SCREEN_WIDTH, type ScreenTree } from '@/lib/screen/tree'
import type { FakeMd7Options } from '@/lib/sysex/fake-md7'
import { oldSettingsTree } from '@/test/fixtures/old-settings-screen'
import '@/test/all-screens'

const putImageData = vi.fn()

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  // jsdom draws nothing: the mirror's canvas gets a context that records what is painted.
  const mirror = {
    createImageData: (width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData,
  } as unknown as CanvasRenderingContext2D
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return this.width === SCREEN_WIDTH && this.height === SCREEN_HEIGHT ? mirror : null
  } as never)
  localStorage.clear()
  // Off by default; these tests look for the notes, or for pages without any.
  localStorage.setItem('md7.screenHelp', 'on')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  putImageData.mockClear()
  window.history.replaceState(null, '', '/')
})

/** The app with the MD-7 Screen open and a virtual MD-7 whose firmware has `capabilities`. */
async function openScreen(
  capabilities = 31,
  screenObjects = false,
  looper: Pick<FakeMd7Options, 'looperPage' | 'looperSwing'> = {},
) {
  window.history.replaceState(null, '', '/kit')
  const device = fakeDevice()
  const unit = giveCard(device.md7, { capabilities, screenObjects, ...looper })
  unit.showScreen({
    mode: 0,
    page: 1,
    row: 0x7f,
    text: 'FREE PLAY\nDemo Patch',
    pixels: new Uint16Array(SCREEN_WIDTH * SCREEN_HEIGHT).fill(0x001f),
    tree: demoTree(),
  })
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'MD-7 Screen' }))
  const guide = await screen.findByRole('complementary', { name: 'MD-7 Screen' })
  return {
    unit,
    user,
    guide,
    picture: (name: string) => within(guide).findByRole('img', { name }, { timeout: 5000 }),
  }
}

/** Presses a control. jsdom has no pointer behind a made-up event for it to capture. */
function press(target: HTMLElement, at: { button: number; clientX?: number; clientY?: number }) {
  target.setPointerCapture = vi.fn()
  fireEvent.pointerDown(target, at)
}

const FREE_PLAY = 'Your MD-7’s screen: Synthesizer, main page'
const SEQUENCER = 'Your MD-7’s screen: Sequencer, sequencer'
const announced = (guide: HTMLElement) => guide.querySelector('[aria-live]')?.textContent

describe('MD-7 Screen with an MD-7', () => {
  it('goes live on its own, with help on the real screen, and follows the MD-7', async () => {
    const { unit, guide, picture } = await openScreen(31, true)
    const live = await picture(FREE_PLAY)
    within(guide).getByText('Live from your MD-7')
    // Real text, not a canvas, and only one picture, which reads as the text on it.
    within(live).getByText('FREE PLAY')
    expect(within(guide).getAllByRole('img', { name: /MD-7/ })).toHaveLength(1)
    expect(document.getElementById(live.getAttribute('aria-describedby')!)?.textContent).toMatch(
      /^Text on screen: FREE PLAY/,
    )
    within(guide).getByRole('button', { name: '5. Filter' })
    expect(announced(guide)).toBe('MD-7: Synthesizer, main page')

    const selected = (name: string) =>
      within(guide).getByRole('tab', { name }).getAttribute('aria-selected')
    act(() => unit.showScreen({ mode: 2, page: 6, text: 'LOOPER', tree: drumLooperTree() }))
    await waitFor(() => expect(selected('Drum Looper')).toBe('true'))
    await within(guide).findByRole('button', { name: '1. Voices' })

    act(() => unit.showScreen({ mode: 7, page: 4, row: 1, text: 'SETTINGS\nBrightness' }))
    await waitFor(() =>
      expect(announced(guide)).toBe('MD-7: Settings, settings, row 2 highlighted'),
    )
    // The guide picks its tab in an effect, a moment after the announcement.
    await waitFor(() => expect(selected('Settings')).toBe('true'))

    // A page without notes says so, and the picture stays.
    act(() => unit.showScreen({ mode: 0, page: 5, row: 0x7f, text: 'SOUNDS' }))
    await within(guide).findByText('There’s no help for this page yet.')
    expect(within(guide).queryByRole('toolbar', { name: 'Notes' })).toBeNull()
    await picture('Your MD-7’s screen: Synthesizer, sound browser')
  })

  it('stops the MD-7 sending when it closes', async () => {
    const { unit, user, guide, picture } = await openScreen()
    await picture(FREE_PLAY)
    expect(unit.screenFlags).toEqual({ state: true, tiles: true })
    await user.click(within(guide).getByRole('button', { name: 'Close the MD-7 Screen' }))
    await waitFor(() => expect(unit.screenFlags).toEqual({ state: false, tiles: false }))
  })

  it('switches the MD-7 when a mode is chosen, not when it is only focused', async () => {
    const { unit, user, guide, picture } = await openScreen(31, true)
    await picture(FREE_PLAY)
    const asked: number[] = []
    unit.onModeSet = (mode) => {
      asked.push(mode)
      setTimeout(
        () => unit.showScreen({ mode, page: 7, text: 'SEQUENCER', tree: sequencerTree() }),
        0,
      )
    }
    const tab = within(guide).getByRole('tab', { name: 'Synthesizer' })
    expect(
      document.getElementById(tab.parentElement!.getAttribute('aria-describedby')!)?.textContent,
    ).toBe('Also switches your MD-7.')
    tab.focus()
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(asked).toEqual([])
    await user.keyboard('{Enter}')
    await picture(SEQUENCER)
    expect(asked).toEqual([4])
    const sequencer = within(guide).getByRole('tab', { name: 'Sequencer' })
    await waitFor(() => expect(sequencer.getAttribute('aria-selected')).toBe('true'))
  })

  it('says when the MD-7 is too busy to switch, and stays live', async () => {
    const { unit, user, guide, picture } = await openScreen(31, true)
    await picture(FREE_PLAY)
    unit.onModeSet = () => 'busy'
    await user.click(within(guide).getByRole('tab', { name: 'Sequencer' }))
    await within(guide).findByText(/can’t change mode just now/)
    expect(await picture(FREE_PLAY)).toBeTruthy()
  })

  it('shows an example on firmware that can’t switch, with a way back', async () => {
    const { unit, user, guide, picture } = await openScreen(31, true)
    await picture(FREE_PLAY)
    await user.click(within(guide).getByRole('tab', { name: 'Sequencer' }))
    await picture('Example MD-7 screen: Sequencer')
    within(guide).getByText(/can’t be switched from here/)
    within(guide).getByRole('link', { name: /^Update the MD-7/ })
    await user.click(within(guide).getByRole('button', { name: 'Back to live' }))
    await picture(FREE_PLAY)

    // The MD-7 moving brings it back too.
    await user.click(within(guide).getByRole('tab', { name: 'Sequencer' }))
    await picture('Example MD-7 screen: Sequencer')
    act(() => unit.showScreen({ mode: 2, page: 6, text: 'LOOPER', tree: drumLooperTree() }))
    expect(await picture('Your MD-7’s screen: Looper, looper')).toBeTruthy()
  })

  it('paints pixels on firmware that sends those, and again after an example', async () => {
    const { user, guide, picture } = await openScreen()
    const live = await picture(FREE_PLAY)
    await waitFor(() => expect(putImageData).toHaveBeenCalled())
    expect(document.getElementById(live.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Text on screen: FREE PLAY, Demo Patch',
    )
    await user.click(within(guide).getByRole('tab', { name: 'Sequencer' }))
    await picture('Example MD-7 screen: Sequencer')
    putImageData.mockClear()
    await user.click(within(guide).getByRole('button', { name: 'Back to live' }))
    await waitFor(() => expect(putImageData).toHaveBeenCalled())
    expect(putImageData.mock.lastCall?.slice(3)).toEqual([0, 0, SCREEN_WIDTH, SCREEN_HEIGHT])
  })

  it('keeps the examples when the firmware can’t share its screen', async () => {
    const { unit, user, guide, picture } = await openScreen(7)
    await within(guide).findByText(/can’t share its screen/, {}, { timeout: 5000 })
    within(guide).getByRole('button', { name: 'Try again' })
    within(guide).getByRole('link', { name: /^Update the MD-7/ })
    await user.click(within(guide).getByRole('tab', { name: 'Sequencer' }))
    await picture('Example MD-7 screen: Sequencer')
    expect(unit.requests.map((request) => request.command)).not.toContain('screenSubscribe')
  })
})

describe('the Synthesizer page’s controls on the live screen', () => {
  beforeEach(() => localStorage.setItem('md7.screenHelp', 'off'))

  /** The capabilities bit 32 is the volume page. */
  async function openControls(capabilities = 63) {
    const opened = await openScreen(capabilities, true)
    const { unit, guide } = opened
    await within(guide).findByRole('slider', { name: 'Filter cutoff' }, { timeout: 5000 })
    return {
      ...opened,
      slider: (name: string) => within(guide).getByRole<HTMLInputElement>('slider', { name }),
      sets: () => unit.requests.filter((request) => request.command === 'paramSet').length,
    }
  }

  it('names every control, starts from the MD-7’s values and follows them', async () => {
    const { unit, guide, slider, sets } = await openControls()
    expect(
      within(guide)
        .getAllByRole('slider')
        .map((each) => each.getAttribute('aria-label')),
    ).toEqual([
      'Pitch bend',
      'Modulation',
      'Filter cutoff',
      'Resonance',
      'Filter envelope',
      'Key tracking',
      'Speaker volume',
      'Octave',
    ])
    expect(slider('Speaker volume').value).toBe('80')
    expect(slider('Speaker volume').getAttribute('aria-valuetext')).toMatch(/^80\s%$/)
    act(() => unit.turn('filterResonance', 12))
    await waitFor(() => expect(slider('Resonance').value).toBe('12'))
    // Reading and following change nothing on the MD-7.
    expect(sets()).toBe(0)
  })

  it('changes a dial from the keyboard and by dragging', async () => {
    const { unit, slider } = await openControls()
    fireEvent.change(slider('Filter cutoff'), { target: { value: '100' } })
    await waitFor(() => expect(unit.params.get('filterCutoff')).toBe(100))

    const spot = slider('Resonance').parentElement!
    press(spot, { button: 0, clientY: 100 })
    expect(document.activeElement).toBe(slider('Resonance'))
    fireEvent.pointerMove(spot, { clientY: 60 })
    fireEvent.pointerUp(spot)
    // A quarter of the whole drag, up from 64.
    await waitFor(() => expect(unit.params.get('filterResonance')).toBe(96))
  })

  it('springs the bend back when it is let go, or left', async () => {
    const { unit, user, slider } = await openControls()
    const bends: number[] = []
    unit.onParamChange = () => bends.push(unit.params.get('bend')!)
    const bend = slider('Pitch bend')
    press(bend.parentElement!, { button: 0, clientY: 100 })
    fireEvent.pointerMove(bend.parentElement!, { clientY: 60 })
    await waitFor(() => expect(bends).toEqual([64]))
    fireEvent.pointerUp(bend.parentElement!)
    await waitFor(() => expect(bends).toEqual([64, 0]))

    fireEvent.change(bend, { target: { value: '-50' } })
    await waitFor(() => expect(unit.params.get('bend')).toBe(-50))
    await user.tab()
    await waitFor(() => expect(unit.params.get('bend')).toBe(0))
    expect(document.getElementById(bend.getAttribute('aria-describedby')!)?.textContent).toMatch(
      /returns to centre/,
    )
  })

  it('picks a sound, and an octave by its step', async () => {
    const { unit, user, guide, slider } = await openControls()
    const sound = within(guide).getByRole<HTMLSelectElement>('combobox', { name: 'Sound' })
    expect(sound.value).toBe('0')
    await user.selectOptions(sound, 'Juno A13 Trumpet')
    await waitFor(() => expect(unit.params.get('patch')).toBe(2))

    const meter = slider('Octave').parentElement!
    vi.spyOn(meter, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 0, 100, 20))
    press(meter, { button: 0, clientX: 75 })
    await waitFor(() => expect(unit.params.get('octave')).toBe(1))
    fireEvent.pointerMove(meter, { buttons: 1, clientX: 500 })
    await waitFor(() => expect(unit.params.get('octave')).toBe(2))
  })

  it('says when the MD-7 keeps its value', async () => {
    const { unit, guide, slider } = await openControls()
    unit.refusesParam = (name) => name === 'octave'
    fireEvent.change(slider('Octave'), { target: { value: '2' } })
    await within(guide).findByText(/The MD-7 kept the octave at 0/)
    expect(slider('Octave').value).toBe('0')
  })

  it('moves the volume control to the output the page shows', async () => {
    const { unit, slider } = await openControls()
    const tree = demoTree()
    tree.nodes.find((node) => node.text === 'SPK VOL')!.text = 'HP VOL'
    act(() => unit.showScreen({ tree }))
    await waitFor(() => expect(slider('Headphone volume').value).toBe('60'))
  })

  it('has no volume on firmware that can’t share it', async () => {
    const { guide } = await openControls(31)
    expect(within(guide).queryByRole('slider', { name: 'Speaker volume' })).toBeNull()
  })

  it('gives way to the help notes and to other pages', async () => {
    const { unit, user, guide } = await openControls()
    await user.click(within(guide).getByRole('switch', { name: 'Show help' }))
    within(guide).getByRole('button', { name: '5. Filter' })
    expect(within(guide).queryByRole('slider')).toBeNull()
    await user.click(within(guide).getByRole('switch', { name: 'Show help' }))
    await within(guide).findByRole('slider', { name: 'Filter cutoff' })
    // The sound browser is over the page.
    act(() => unit.showScreen({ mode: 0, page: 5, text: 'SOUNDS' }))
    await waitFor(() => expect(within(guide).queryByRole('slider')).toBeNull())
  })
})

describe('the rows of the live MIDI / USB and Settings pages', () => {
  beforeEach(() => localStorage.setItem('md7.screenHelp', 'off'))

  async function openRows(
    page: 'midi' | 'settings',
    capabilities = 63,
    settings: ScreenTree = settingsTree(),
  ) {
    const opened = await openScreen(capabilities, true)
    const { unit, guide, picture } = opened
    act(() =>
      unit.showScreen(
        page === 'midi'
          ? { mode: 6, page: 10, text: 'MIDI / USB', tree: midiTree() }
          : { mode: 7, page: 4, row: 0, text: 'SETTINGS', tree: settings },
      ),
    )
    await picture(
      page === 'midi'
        ? 'Your MD-7’s screen: MIDI / USB, MIDI page'
        : 'Your MD-7’s screen: Settings, settings',
    )
    return {
      ...opened,
      list: (name: string) => within(guide).findByRole<HTMLSelectElement>('combobox', { name }),
      toggle: (name: string) => within(guide).findByRole<HTMLInputElement>('switch', { name }),
      sets: () => unit.requests.filter((request) => request.command === 'paramSet').length,
    }
  }

  it('changes the MIDI rows from their lists, and follows the MD-7', async () => {
    const { unit, user, list, toggle, sets } = await openRows('midi')
    const channel = await list('MIDI channel')
    expect(channel.value).toBe('1')
    expect((await toggle('USB MIDI')).checked).toBe(true)
    expect(sets()).toBe(0)

    await user.selectOptions(channel, '10')
    await waitFor(() => expect(unit.params.get('midiChannel')).toBe(10))
    const names = [
      ['M0 disc feel', 'm0Control'],
      ['M0 disc feature', 'm0Feature'],
      ['M1 disc feel', 'm1Control'],
      ['M1 disc feature', 'm1Feature'],
    ]
    for (const [name, id] of names) {
      await user.selectOptions(await list(name), '2')
      await waitFor(() => expect(unit.params.get(id)).toBe(2))
    }
    act(() => unit.turn('midiChannel', 3))
    await waitFor(() => expect(channel.value).toBe('3'))
  })

  it('says why Bluetooth can’t go on, and changes nothing', async () => {
    const { user, guide, toggle, sets } = await openRows('midi')
    const bluetooth = await toggle('Bluetooth MIDI')
    expect(bluetooth.getAttribute('aria-disabled')).toBe('true')
    const reason = /Bluetooth and USB MIDI can’t both be on/
    expect(
      document.getElementById(bluetooth.getAttribute('aria-describedby')!)?.textContent,
    ).toMatch(reason)
    bluetooth.focus()
    await user.keyboard(' ')
    expect(within(guide).getByText(reason, { selector: '[role=status]' })).toBeTruthy()
    expect(bluetooth.checked).toBe(false)
    expect(sets()).toBe(0)
  })

  it('asks before turning USB MIDI off, which loses the MD-7', async () => {
    const { unit, user, toggle, sets } = await openRows('midi')
    const usb = await toggle('USB MIDI')
    await user.click(usb)
    await user.click(await screen.findByRole('button', { name: 'Keep USB MIDI on' }))
    expect(usb.checked).toBe(true)
    expect(sets()).toBe(0)

    await user.click(usb)
    await user.click(await screen.findByRole('button', { name: 'Turn off USB MIDI' }))
    await waitFor(() => expect(unit.params.get('usbMidi')).toBe(0))
  })

  it.each([
    ['1.0.5', settingsTree()],
    ['older firmware', oldSettingsTree()],
  ])('switches the Settings rows and drags the brightness on %s', async (_, tree) => {
    const { unit, user, guide, toggle } = await openRows('settings', 63, tree)
    await user.click(await toggle('Dual output'))
    await waitFor(() => expect(unit.params.get('dualOut')).toBe(1))

    const led = within(guide).getByRole<HTMLInputElement>('slider', { name: 'LED brightness' })
    expect(led.value).toBe('80')
    press(led.parentElement!, { button: 0, clientY: 100 })
    fireEvent.pointerMove(led.parentElement!, { clientY: 180 })
    fireEvent.pointerUp(led.parentElement!)
    await waitFor(() => expect(unit.params.get('ledBrightness')).toBe(30))

    await user.click(await toggle('USB audio'))
    expect(unit.params.get('usbAudio')).toBe(0)
    await user.click(await screen.findByRole('button', { name: 'Turn on USB audio' }))
    await waitFor(() => expect(unit.params.get('usbAudio')).toBe(1))

    const live = within(guide).getByRole('img', { name: /^Your MD-7/ }).parentElement!
    expect(within(live).queryAllByRole('combobox')).toEqual([])
    expect(within(live).getAllByRole('switch')).toHaveLength(2)
    expect(within(live).getAllByRole('slider')).toHaveLength(1)
  })

  it('takes a Settings control away while its row is scrolled out of sight', async () => {
    const { unit, guide, toggle } = await openRows('settings')
    await toggle('USB audio')
    // Row 2's list cuts USB-Audio off at the top.
    act(() => unit.showScreen({ tree: settingsTree(undefined, 2) }))
    await waitFor(() =>
      expect(within(guide).queryByRole('switch', { name: 'USB audio' })).toBeNull(),
    )
    await toggle('Dual output')
    within(guide).getByRole('slider', { name: 'LED brightness' })

    act(() => unit.showScreen({ tree: settingsTree(undefined, 6) }))
    await waitFor(() => expect(within(guide).queryByRole('slider')).toBeNull())
    expect(within(guide).queryByRole('switch', { name: 'Dual output' })).toBeNull()
    act(() => unit.showScreen({ tree: settingsTree() }))
    await toggle('USB audio')
  })

  it('leaves the MIDI page to look at on firmware that can’t share it', async () => {
    const { guide } = await openRows('midi', 31)
    await waitFor(() => expect(within(guide).queryByText(/Reading/)).toBeNull())
    expect(within(guide).queryByRole('switch', { name: 'USB MIDI' })).toBeNull()
    expect(within(guide).queryByText(/Click a row/)).toBeNull()
  })
})

describe('the live Drum Looper page', () => {
  beforeEach(() => localStorage.setItem('md7.screenHelp', 'off'))

  async function openLooper(looper?: Parameters<typeof openScreen>[2]) {
    const opened = await openScreen(63, true, looper)
    const { unit, guide, picture } = opened
    act(() => unit.showScreen({ mode: 2, page: 6, text: 'LOOPER', tree: drumLooperTree() }))
    await picture('Your MD-7’s screen: Looper, looper')
    return {
      ...opened,
      step: (name: string) => within(guide).findByRole('button', { name }),
      sets: () => unit.requests.filter((request) => request.command === 'paramSet').length,
    }
  }
  const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true'

  it('adds and takes away hits, and follows the MD-7', async () => {
    const { unit, user, guide, step, sets } = await openLooper()
    const kick = await step('1. Kick, step 1')
    expect(pressed(kick)).toBe(true)
    expect(
      within(within(guide).getByRole('group', { name: 'Pattern' })).getAllByRole('button'),
    ).toHaveLength(7 * 16)
    expect(sets()).toBe(0)

    await user.click(kick)
    await waitFor(() => expect(unit.params.get('looperStep1')).toBe(4))
    expect(pressed(kick)).toBe(false)
    // Two voices on one step, one after the other, both stay.
    fireEvent.click(await step('2. Snare, step 1'))
    fireEvent.click(await step('7. Clap, step 1'))
    await waitFor(() => expect(unit.params.get('looperStep1')).toBe(4 + 2 + 64))

    act(() => unit.turn('looperStep16', 8))
    const open = await step('4. OHH, step 16')
    await waitFor(() => expect(pressed(open)).toBe(true))
  })

  it('is one tab stop, moved with the arrows, Home and End', async () => {
    const { unit, user, guide, step } = await openLooper()
    const group = await within(guide).findByRole('group', { name: 'Pattern' })
    expect(document.getElementById(group.getAttribute('aria-describedby')!)?.textContent).toMatch(
      /arrow keys/,
    )
    const stops = () =>
      within(group)
        .getAllByRole('button')
        .filter((button) => button.tabIndex === 0)
        .map((button) => button.getAttribute('aria-label'))
    expect(stops()).toEqual(['1. Kick, step 1'])
    act(() => within(group).getAllByRole('button')[0].focus())
    const focused = () => document.activeElement?.getAttribute('aria-label')
    await user.keyboard('{ArrowUp}{ArrowLeft}')
    expect(focused()).toBe('1. Kick, step 1')
    await user.keyboard('{ArrowDown}{ArrowRight}')
    expect(focused()).toBe('2. Snare, step 2')
    await user.keyboard('{End}{ArrowRight}')
    expect(focused()).toBe('2. Snare, step 16')
    expect(stops()).toEqual(['2. Snare, step 16'])
    await user.keyboard(' ')
    await waitFor(() => expect(unit.params.get('looperStep16')).toBe(2))
    expect(pressed(await step('2. Snare, step 16'))).toBe(true)
    await user.keyboard('{Home}')
    expect(focused()).toBe('2. Snare, step 1')
  })

  it('plays, pauses and sets the tempo', async () => {
    const { unit, user, guide, step } = await openLooper()
    await user.click(await step('Play'))
    await waitFor(() => expect(unit.params.get('looperPlaying')).toBe(1))
    await user.click(await step('Pause'))
    await waitFor(() => expect(unit.params.get('looperPlaying')).toBe(0))

    const tempo = within(guide).getByRole<HTMLInputElement>('slider', { name: 'Tempo' })
    expect(tempo.getAttribute('aria-valuetext')).toBe('120 BPM')
    fireEvent.change(tempo, { target: { value: '174' } })
    await waitFor(() => expect(unit.params.get('looperTempo')).toBe(174))
  })

  it('sets the swing, follows the MD-7’s own keys and says what it does', async () => {
    const { unit, user, guide } = await openLooper()
    const swing = await within(guide).findByRole<HTMLInputElement>('slider', { name: 'Swing' })
    expect([swing.min, swing.max, swing.value]).toEqual(['50', '75', '50'])
    fireEvent.change(swing, { target: { value: '66' } })
    await waitFor(() => expect(unit.params.get('looperSwing')).toBe(66))
    expect(swing.getAttribute('aria-valuetext')).toMatch(/^66\s?%$/)

    act(() => unit.turn('looperSwing', 68))
    await waitFor(() => expect(swing.value).toBe('68'))

    await user.click(within(guide).getByRole('button', { name: 'About swing' }))
    within(guide).getByText(/67% is a triplet feel/)

    // It is the whole loop's, so it isn't among the chosen drum's settings.
    const kick = within(guide).getByRole('group', { name: '1. Kick' })
    within(kick).getByRole('slider', { name: 'Volume' })
    expect(within(kick).queryByRole('slider', { name: 'Swing' })).toBeNull()
  })

  it('has no swing on firmware from before it, and everything else', async () => {
    const { guide, step } = await openLooper({ looperSwing: false })
    await step('1. Kick, step 1')
    within(guide).getByRole('slider', { name: 'Tempo' })
    within(guide).getByRole('combobox', { name: 'Sound' })
    expect(within(guide).queryByRole('slider', { name: 'Swing' })).toBeNull()
  })

  it('changes the sound and mix of the voice whose name is chosen', async () => {
    const { unit, user, guide } = await openLooper()
    const voices = await within(guide).findByRole('radiogroup', { name: 'Voices' })
    expect(within(voices).getAllByRole('radio')).toHaveLength(7)
    await user.click(within(voices).getByRole('radio', { name: '3. CHH' }))
    const voice = within(guide).getByRole('group', { name: '3. CHH' })

    const sound = within(voice).getByRole<HTMLSelectElement>('combobox', { name: 'Sound' })
    expect(sound.value).toBe('2')
    await user.selectOptions(sound, 'Cowbell')
    await waitFor(() => expect(unit.params.get('looperSound3')).toBe(9))
    for (const [name, id, value] of [
      ['Volume', 'looperVolume3', 60],
      // Full left, which the MD-7 counts from 0.
      ['Pan', 'looperPan3', -64],
      ['Pitch', 'looperPitch3', -5],
    ] as const) {
      const slider = within(voice).getByRole('slider', { name })
      fireEvent.change(slider, { target: { value: `${value}` } })
      const sent = name === 'Pan' ? 0 : value
      await waitFor(() => expect(unit.params.get(id)).toBe(sent))
    }
    expect(unit.params.get('looperVolume1')).toBe(100)
  })

  it('says why the MD-7 kept its sound', async () => {
    const { unit, user, guide } = await openLooper()
    unit.refusesParam = (name) => name === 'looperSound1'
    const sound = await within(guide).findByRole<HTMLSelectElement>('combobox', { name: 'Sound' })
    await user.selectOptions(sound, 'Ride')
    await within(guide).findByText(/Close its sound menu/)
    expect(sound.value).toBe('0')
  })

  it('is only to look at on firmware that can’t share it', async () => {
    const { unit, guide } = await openLooper({ looperPage: false })
    const dumps = () => unit.requests.filter((request) => request.command === 'paramDump')
    await waitFor(() => expect(dumps().some((dump) => dump.data.page === 4)).toBe(true))
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(within(guide).queryByText(/Click squares/)).toBeNull()
    expect(within(guide).queryByRole('button', { name: /step/ })).toBeNull()
    expect(within(guide).queryByRole('button', { name: 'Play' })).toBeNull()
    expect(within(guide).queryByRole('combobox', { name: 'Sound' })).toBeNull()
    expect(within(guide).queryByRole('slider', { name: 'Swing' })).toBeNull()
  })
})
