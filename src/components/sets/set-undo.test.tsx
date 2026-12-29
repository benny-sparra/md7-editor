import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { typicalCard } from '@/test/fixtures/cards'
import '@/test/all-screens'

async function renderScreen(route: 'kit' | 'samples') {
  window.history.replaceState(null, '', `/${route}`)
  render(
    <DeviceProvider
      device={fakeDevice({ seedSet: true, card: new MemoryCardStore(typicalCard().files) })}
    >
      <App />
    </DeviceProvider>,
  )
  await screen.findByRole('button', { name: 'Undo' }, { timeout: 10_000 })
  return userEvent.setup()
}

const button = (name: 'Undo' | 'Redo') => screen.getByRole('button', { name })
/** What a button's accessible description says. */
const described = (element: HTMLElement) =>
  document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent
const says = (text: string) =>
  waitFor(() =>
    expect(screen.getAllByRole('status').map((status) => status.textContent)).toContain(text),
  )

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('undo and redo on the screens', () => {
  it('undoes and redoes a pad from the buttons, saying what it did', async () => {
    const user = await renderScreen('kit')
    expect(button('Undo').getAttribute('aria-disabled')).toBe('true')
    expect(described(button('Undo'))).toBe('Nothing to undo.')
    expect(described(button('Redo'))).toBe('Nothing to redo.')

    screen.getByRole('button', { name: 'C4: KICK.wav' }).focus()
    await user.keyboard('{Delete}')
    expect(button('Undo').getAttribute('aria-disabled')).toBeNull()
    expect(described(button('Undo'))).toBe('C4 cleared')

    await user.click(button('Undo'))
    screen.getByRole('button', { name: 'C4: KICK.wav' })
    await says('Undone: C4 cleared.')
    // With nothing left to undo it stays in place, and keeps focus.
    expect(document.activeElement).toBe(button('Undo'))
    expect(button('Undo').getAttribute('aria-disabled')).toBe('true')

    await user.click(button('Redo'))
    screen.getByRole('button', { name: 'C4: Empty' })
    await says('Redone: C4 cleared.')
  })

  /** Pads by name, without working out every accessible name on the screen. */
  const pad = (key: number) => document.querySelector(`[data-key="${key}"]`) as HTMLElement
  const clearPad = (key: number) => fireEvent.keyDown(pad(key), { key: 'Delete' })
  const isEmpty = (key: number) => pad(key).getAttribute('aria-label')!.endsWith(': Empty')
  const press = (
    target: Element,
    keys: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; code?: string },
  ) => fireEvent.keyDown(target, { code: `Key${keys.key.toUpperCase()}`, ...keys })

  it('takes the shortcuts from anywhere on Pads', async () => {
    await renderScreen('kit')
    clearPad(0)
    expect(isEmpty(0)).toBe(true)
    press(pad(3), { key: 'z', metaKey: true })
    expect(isEmpty(0)).toBe(false)
    press(document.body, { key: 'Z', metaKey: true, shiftKey: true })
    expect(isEmpty(0)).toBe(true)
    // A layout without Latin letters.
    press(document.body, { key: 'я', code: 'KeyZ', ctrlKey: true })
    expect(isEmpty(0)).toBe(false)
    press(document.body, { key: 'y', ctrlKey: true })
    expect(isEmpty(0)).toBe(true)
  })

  it('leaves the shortcuts to a text field, and to a dialog over the page', async () => {
    const user = await renderScreen('kit')
    clearPad(0)
    press(screen.getByRole('searchbox', { name: 'Search samples' }), { key: 'z', ctrlKey: true })
    expect(isEmpty(0)).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Import…' }))
    const dialog = screen.getByRole('dialog', { name: 'Import samples' })
    press(dialog, { key: 'z', ctrlKey: true })
    // Nor with focus on the page behind it.
    press(document.body, { key: 'z', ctrlKey: true })
    expect(isEmpty(0)).toBe(true)
  })

  it('undoes a sample taken out of the set on Samples', async () => {
    const user = await renderScreen('samples')
    await screen.findByRole('radio', { name: /, slot 258$/ }, { timeout: 10_000 })
    await user.click(screen.getByRole('button', { name: 'Remove from set…' }))
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: /^(Clear|Remove)/ }),
    )
    await waitFor(() => expect(screen.queryByRole('radio', { name: /, slot 258$/ })).toBeNull())
    await user.click(button('Undo'))
    await screen.findByRole('radio', { name: /, slot 258$/ })
    await says('Undone: KICK out of slot 258.')
  })

  /** Opens C4's slot editor after clearing another pad, which is then the last step. */
  async function openEditor() {
    const user = await renderScreen('kit')
    clearPad(1)
    await user.click(screen.getByRole('button', { name: 'Edit KICK' }))
    const dialog = within(screen.getByRole('dialog', { name: 'KICK' }))
    const tune = dialog.getByRole('slider', { name: 'Semitones' }) as HTMLInputElement
    /** Drags the knob up in two moves, from wherever it is. */
    const drag = () => {
      const knob = tune.parentElement!
      // jsdom has no active pointer for a synthetic event, and capturing one throws.
      knob.setPointerCapture = vi.fn()
      fireEvent.pointerDown(knob, { button: 0, clientY: 100 })
      fireEvent.pointerMove(knob, { clientY: 80 })
      fireEvent.pointerMove(knob, { clientY: 60 })
      fireEvent.pointerUp(knob)
    }
    return { user, dialog, tune, drag }
  }

  it('takes back only the slot’s trim and tuning in its editor, a drag at a time', async () => {
    const { user, dialog, tune, drag } = await openEditor()
    const undo = dialog.getByRole('button', { name: 'Undo' })
    expect(described(undo)).toBe('No trim or tuning to undo for this slot.')
    drag()
    const once = Number(tune.value)
    expect(once).toBeGreaterThan(0)
    drag()
    expect(Number(tune.value)).toBeGreaterThan(once)
    press(tune, { key: 'z', ctrlKey: true })
    expect(Number(tune.value)).toBe(once)
    await user.click(undo)
    expect(tune.value).toBe('0')
    await says('Undone: tuning of slot 258.')
    press(tune, { key: 'z', ctrlKey: true })
    expect(isEmpty(1)).toBe(true)
  })

  it('leaves Edit audio to its own undo, and steps past the editor once it closes', async () => {
    const { user, dialog, tune, drag } = await openEditor()
    drag()
    const tuned = tune.value
    await user.click(dialog.getByRole('tab', { name: 'Edit audio' }))
    await dialog.findByRole('toolbar', { name: 'Edit tools' })
    press(document.body, { key: 'z', ctrlKey: true })
    expect(tune.value).toBe(tuned)
    await user.click(dialog.getByRole('button', { name: 'Close' }))
    press(document.body, { key: 'z', ctrlKey: true })
    press(document.body, { key: 'z', ctrlKey: true })
    expect(isEmpty(1)).toBe(false)
  })
})
