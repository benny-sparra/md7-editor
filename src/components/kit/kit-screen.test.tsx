import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { typicalCard } from '@/test/fixtures/cards'

async function renderKit() {
  window.history.replaceState(null, '', '/kit')
  render(
    <DeviceProvider device={fakeDevice({ card: new MemoryCardStore(typicalCard().files) })}>
      <App />
    </DeviceProvider>,
  )
  return screen.findByRole('tabpanel', { name: /^All/ })
}

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('KitScreen', () => {
  it('names the steps and the crate rail', async () => {
    await renderKit()
    const steps = screen.getByRole('list', { name: 'How to build the kit' })
    expect(
      within(steps)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['1Pick a key', '2Drop a sample on it'])
    const rail = screen.getByRole('tablist', { name: 'Slot crates' })
    expect(
      within(rail)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['All9', 'Favourites0', 'Unused2'])
  })

  it('puts a clicked tile on the selected key', async () => {
    const crate = await renderKit()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'G4: Empty' }))
    await user.click(
      within(crate).getByRole('button', { name: 'Put slot 264, CONGA_LO.wav, on G4' }),
    )
    expect(screen.getByRole('button', { name: 'G4: CONGA_LO.wav' })).toBeTruthy()
    expect(within(crate).getAllByText('On G4')).toHaveLength(1)
  })

  it('moves between crates with the arrow keys', async () => {
    await renderKit()
    const user = userEvent.setup()
    screen.getByRole('tab', { name: /^All/ }).focus()
    await user.keyboard('{End}')
    const unused = await screen.findByRole('tabpanel', { name: /^Unused/ })
    expect(within(unused).getAllByRole('listitem')).toHaveLength(2)
    await user.keyboard('{ArrowUp}')
    const favourites = await screen.findByRole('tabpanel', { name: /^Favourites/ })
    await waitFor(() => expect(within(favourites).getByText(/^No favourite slots/)).toBeTruthy())
  })
  it("clears a key from its menu, and only the chosen key's menu is a tab stop", async () => {
    await renderKit()
    const user = userEvent.setup()
    const menus = screen.getAllByRole('button', { name: /^Key .* actions$/ })
    expect(menus).toHaveLength(7)
    expect(menus.filter((menu) => menu.tabIndex === 0).map((menu) => menu.ariaLabel)).toEqual([
      'Key C4 actions',
    ])
    await user.click(screen.getByRole('button', { name: 'Key D4 actions' }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(
      expect.arrayContaining(['Play', 'Clear key']),
    )
    const menu = screen.getByRole('menu', { name: 'Key D4 actions' })
    await user.click(within(menu).getByRole('menuitem', { name: 'Clear key' }))
    expect(screen.getByRole('button', { name: 'D4: Empty' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Key D4 actions' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: /^Slot on/ })).toBeNull()
  })
})
