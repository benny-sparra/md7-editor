import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { demoTree, drumLooperTree, sequencerTree } from '@/lib/screen/demo'
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '@/lib/screen/tree'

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
async function openScreen(capabilities = 31, screenObjects = false) {
  window.history.replaceState(null, '', '/kit')
  const device = fakeDevice()
  const unit = giveCard(device.md7, { capabilities, screenObjects })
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

const FREE_PLAY = 'Your MD-7’s screen: Free Play, main page'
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
    expect(announced(guide)).toBe('MD-7: Free Play, main page')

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
    await picture('Your MD-7’s screen: Free Play, sound browser')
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
    const tab = within(guide).getByRole('tab', { name: 'Free Play' })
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

describe('Free Play’s controls on the live screen', () => {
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
    fireEvent.pointerDown(spot, { button: 0, clientY: 100 })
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
    fireEvent.pointerDown(bend.parentElement!, { button: 0, clientY: 100 })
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
    fireEvent.pointerDown(meter, { button: 0, clientX: 75 })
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
