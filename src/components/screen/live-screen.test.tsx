import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { demoTree, drumLooperTree } from '@/lib/screen/demo'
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
    return this.getAttribute('role') === 'img' && this.width === SCREEN_WIDTH ? mirror : null
  } as never)
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  putImageData.mockClear()
  window.history.replaceState(null, '', '/')
})

/** The app with the guide open and a virtual MD-7 whose firmware has `capabilities`. */
async function openGuide(capabilities = 31, screenObjects = false) {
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
  await user.click(await screen.findByRole('button', { name: 'Learn the MD-7' }))
  const guide = await screen.findByRole('complementary', { name: 'Learn the MD-7' })
  return { unit, user, guide }
}

const live = () =>
  screen.getByRole('complementary', { name: 'Learn the MD-7' }).querySelector('[aria-live]')

describe('LiveScreen', () => {
  it('mirrors the MD-7’s screen from the keyboard, and the guide follows it', async () => {
    const { unit, user, guide } = await openGuide()
    const toggle = within(guide).getByRole<HTMLInputElement>('switch', {
      name: 'Show my MD-7’s screen',
    })
    expect(toggle.checked).toBe(false)
    toggle.focus()
    await user.keyboard(' ')
    expect(toggle.checked).toBe(true)
    expect(localStorage.getItem('md7.screenMirror')).toBe('on')

    const picture = await within(guide).findByRole(
      'img',
      { name: 'Your MD-7’s screen: Free Play, main page' },
      { timeout: 5000 },
    )
    await waitFor(() => expect(putImageData).toHaveBeenCalled())
    // Its text alternative is the text the MD-7 sends.
    const text = document.getElementById(picture.getAttribute('aria-describedby')!)
    expect(
      within(text!)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['FREE PLAY', 'Demo Patch'])
    expect(live()?.textContent).toBe('MD-7: Free Play, main page')
    expect(unit.screenFlags).toEqual({ state: true, tiles: true })

    // The guide follows the MD-7 to the Looper, and a row highlighted on Settings is announced.
    act(() => unit.showScreen({ mode: 2, page: 6, text: 'LOOPER' }))
    const selected = (name: string) =>
      within(guide).getByRole('tab', { name }).getAttribute('aria-selected')
    await waitFor(() => expect(selected('Drum Looper')).toBe('true'))
    act(() => unit.showScreen({ mode: 7, page: 4, row: 1, text: 'SETTINGS\nBrightness' }))
    await waitFor(() =>
      expect(live()?.textContent).toBe('MD-7: Settings, settings, row 2 highlighted'),
    )
    expect(selected('Settings')).toBe('true')

    // Off again: the MD-7 stops sending.
    await user.keyboard(' ')
    await waitFor(() => expect(unit.screenFlags).toEqual({ state: false, tiles: false }))
    expect(within(guide).queryByRole('img', { name: /^Your MD-7/ })).toBeNull()
  })

  it('draws the screen itself when the MD-7 sends what it draws', async () => {
    localStorage.setItem('md7.screenMirror', 'on')
    const { unit, guide } = await openGuide(31, true)
    const picture = await within(guide).findByRole(
      'img',
      { name: 'Your MD-7’s screen: Free Play, main page' },
      { timeout: 5000 },
    )
    // Real text, not a canvas, and only one picture.
    await within(picture).findByText('FREE PLAY')
    expect(within(guide).getAllByRole('img', { name: /^Your MD-7/ })).toHaveLength(1)
    expect(putImageData).not.toHaveBeenCalled()
    act(() => unit.showScreen({ mode: 2, page: 6, text: 'LOOPER', tree: drumLooperTree() }))
    await waitFor(() => expect(within(picture).queryByText('FREE PLAY')).toBeNull())
  })

  it('says when the firmware can’t share its screen', async () => {
    localStorage.setItem('md7.screenMirror', 'on')
    const { unit, guide } = await openGuide(7)
    await within(guide).findByText(/can’t share its screen/, {}, { timeout: 5000 })
    within(guide).getByRole('button', { name: 'Try again' })
    expect(unit.requests.map((request) => request.command)).not.toContain('screenSubscribe')
  })
})
