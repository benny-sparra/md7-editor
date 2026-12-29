import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { emptySet, SET_FIXTURE_TIME } from '@/test/fixtures/sets'
import '@/test/all-screens'

/** The app with no card and three Sets, Bass the most recently updated. */
async function renderWithSets() {
  const device = fakeDevice()
  await device.sets.put(emptySet({ id: 'set-a', name: 'Acid' }))
  await device.sets.put(emptySet({ id: 'set-c', name: 'Chords', updatedAt: SET_FIXTURE_TIME + 1 }))
  await device.sets.put(emptySet({ id: 'set-b', name: 'Bass', updatedAt: SET_FIXTURE_TIME + 2 }))
  window.history.replaceState(null, '', '/kit')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  return screen.findByRole('button', { name: 'Set: Bass' })
}

/** The list opens with focus on the active Set. */
const waitForFocusedOption = () =>
  waitFor(() => expect(document.activeElement).toBe(screen.getByRole('option', { name: /^Bass/ })))

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('SetSwitcher', () => {
  it('names the active set and says it isn’t on a card yet', async () => {
    const trigger = await renderWithSets()
    expect(trigger.getAttribute('aria-haspopup')).toBe('listbox')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    const described = trigger.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(described)?.textContent).toBe('Not on a card yet')
  })

  it('lists the sets and moves between them with the arrow keys, Home and End', async () => {
    const trigger = await renderWithSets()
    const user = userEvent.setup()
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const list = screen.getByRole('listbox', { name: 'Sets' })
    const options = within(list).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual([
      'Bass0 samples',
      'Chords0 samples',
      'Acid0 samples',
    ])
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ])
    // Focus starts on the active Set.
    await waitFor(() => expect(document.activeElement).toBe(options[0]))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(options[1])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(options[2])
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(options[2])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(options[0])
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(options[0])
  })

  it('closes when its button is pressed again', async () => {
    const trigger = await renderWithSets()
    const user = userEvent.setup()
    await user.click(trigger)
    await waitForFocusedOption()
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('listbox', { name: 'Sets' })).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('makes a set active with Enter and hands focus back', async () => {
    const trigger = await renderWithSets()
    const user = userEvent.setup()
    await user.click(trigger)
    await waitForFocusedOption()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(await screen.findByRole('button', { name: 'Set: Chords' })).toBe(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
    expect(localStorage.getItem('md7-editor.active-set')).toBe('set-c')
  })

  it('closes on Escape without changing the set', async () => {
    const trigger = await renderWithSets()
    const user = userEvent.setup()
    await user.click(trigger)
    await waitForFocusedOption()
    await user.keyboard('{ArrowDown}{Escape}')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
    expect(trigger.getAttribute('aria-label')).toBe('Set: Bass')
  })
})
