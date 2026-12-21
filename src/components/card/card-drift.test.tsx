import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { DeviceProvider } from '@/lib/device/device-provider'
import { deviceWithSetOnUnit, editOnUnit } from '@/test/device-drift'

async function connect() {
  const { device, unit, set } = await deviceWithSetOnUnit()
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'More set and card actions' }))
  await user.click(screen.getByRole('menuitem', { name: 'Open MD-7’s card over USB' }))
  const trigger = screen.getByRole('button', { name: `Set: ${set.name}` })
  const described = () =>
    document.getElementById(trigger.getAttribute('aria-describedby') ?? '')?.textContent
  await waitFor(() => expect(described()).toBe('Active on MD-7'), { timeout: 5000 })
  return { device, unit, set, user, described }
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// The unit's card is read over fake MIDI, a chunk at a time: on a busy CI runner keeping it as a
// new set alone has taken 19 s.
describe('drift against the MD-7', { timeout: 45_000 }, () => {
  it('shows an edit made on the unit and takes it into the set from the keyboard', async () => {
    const { device, unit, set, user, described } = await connect()
    const slot = editOnUnit(unit, set)
    await waitFor(() => expect(described()).toBe('Active, edited'), { timeout: 5000 })
    expect(screen.getByText(/1 difference\. The MD-7 was changed/)).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Sets on the card' }).textContent).toContain(
      'Active, changed on the MD-7',
    )

    screen.getByRole('button', { name: 'Update set' }).focus()
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog', { name: `Update ${set.name} from the MD-7?` })
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    within(dialog).getByRole('button', { name: 'Update set' }).focus()
    await user.keyboard('{Enter}')

    await waitFor(
      () => expect(document.activeElement?.textContent).toBe(`${set.name} now matches the MD-7.`),
      { timeout: 5000 },
    )
    await waitFor(() => expect(described()).toBe('Active on MD-7'))
    expect((await device.sets.get(set.id))?.info.kit[0]).toBe(slot)
    expect(await device.sets.versions(set.id)).toHaveLength(2)
  })

  it('keeps the unit’s edits as another set', async () => {
    const { device, unit, set, user } = await connect()
    editOnUnit(unit, set)
    await user.click(
      await screen.findByRole('button', { name: 'Save as new set' }, { timeout: 5000 }),
    )
    await waitFor(async () => expect(await device.sets.list()).toHaveLength(2), { timeout: 35_000 })
    expect((await device.sets.get(set.id))?.info).toEqual(set.info)
  })
})
