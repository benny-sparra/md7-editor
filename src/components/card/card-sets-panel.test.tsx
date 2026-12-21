import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH } from '@/lib/card/types'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { ACTIVE_PATH, serialiseSetFile } from '@/lib/sets/card-sets'
import { typicalCard } from '@/test/fixtures/cards'
import { cardInfo, emptySet } from '@/test/fixtures/sets'

const full = cardInfo(typicalCard())
const bare = emptySet().info

/** A card playing `Beats`, with `Silence` beside it. */
async function cardWithTwo(options: { writable?: boolean } = {}) {
  const card = new MemoryCardStore(typicalCard().files)
  await card.write('SETS/a.json', serialiseSetFile({ id: 'a', name: 'Beats', info: full }))
  await card.write('SETS/b.json', serialiseSetFile({ id: 'b', name: 'Silence', info: bare }))
  await card.write(ACTIVE_PATH, 'a')
  if (options.writable === false) Object.defineProperty(card, 'writable', { value: false })
  return card
}

async function renderHome(card: MemoryCardStore) {
  render(
    <DeviceProvider device={fakeDevice({ card, seedSet: true })}>
      <App />
    </DeviceProvider>,
  )
  return screen.findByRole('list', { name: 'Sets on the card' }, { timeout: 5000 })
}

const text = async (card: MemoryCardStore, path: string) =>
  new TextDecoder().decode(await card.read(path))

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('CardSetsPanel', () => {
  it('lists the sets on the card and which is active', async () => {
    const list = await renderHome(await cardWithTwo())
    const [beats, silence] = within(list).getAllByRole('listitem')
    expect(beats!.textContent).toContain('Beats9 samples')
    expect(beats!.textContent).toContain('Active')
    expect(within(beats!).queryByRole('button')).toBeNull()
    within(silence!).getByRole('button', { name: 'Make Silence active' })
  })

  it('makes another set active from the keyboard, after asking', async () => {
    const card = await cardWithTwo()
    const list = await renderHome(card)
    const user = userEvent.setup()
    const button = within(list).getByRole('button', { name: 'Make Silence active' })
    button.focus()
    await user.keyboard('{Enter}')
    const dialog = screen.getByRole('dialog', { name: 'Make Silence active on MD7?' })
    // Close takes the first focus, so Enter alone writes nothing.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))

    within(dialog).getByRole('button', { name: 'Make active' }).focus()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(
        'Silence is now the active set on the card.',
      ),
    )
    expect(document.activeElement?.getAttribute('role')).toBe('status')
    expect(await text(card, MANIFEST_PATH)).toBe(serialiseLoadInfo(bare))
    expect(await text(card, ACTIVE_PATH)).toBe('b')
    within(list).getByRole('button', { name: 'Make Beats active' })
  })

  it('says why a read-only card can’t be switched', async () => {
    const list = await renderHome(await cardWithTwo({ writable: false }))
    const button = within(list).getByRole<HTMLButtonElement>('button', {
      name: 'Make Silence active',
    })
    expect(button.disabled).toBe(true)
    const described = button.getAttribute('aria-describedby') ?? ''
    expect(document.getElementById(described)?.textContent).toBe(
      'The card is open read only, so nothing can be written to it.',
    )
  })

  it('marks the set this browser has that the card plays', async () => {
    const card = new MemoryCardStore(typicalCard().files)
    render(
      <DeviceProvider device={fakeDevice({ card, seedSet: true })}>
        <App />
      </DeviceProvider>,
    )
    const sets = await screen.findByRole('list', { name: 'Your sets' })
    await waitFor(() => expect(sets.textContent).toContain('Active on card'), { timeout: 5000 })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Set: MD7' }))
    expect(screen.getByRole('option', { name: /^MD7/ }).textContent).toContain('Active on card')
  })

  describe('over USB', () => {
    function renderUsb() {
      const device = fakeDevice({ seedSet: true })
      const files = typicalCard().files.map(
        ([path, data]) =>
          [path, typeof data === 'string' ? new TextEncoder().encode(data) : data] as const,
      )
      giveCard(device.md7, { delayMs: 0, files: Object.fromEntries(files) })
      render(
        <DeviceProvider device={device}>
          <App />
        </DeviceProvider>,
      )
      return device
    }

    it('connects to the MD-7’s card from the keyboard and lets go again', async () => {
      renderUsb()
      const user = userEvent.setup()
      const more = await screen.findByRole(
        'button',
        { name: 'More set and card actions' },
        { timeout: 5000 },
      )
      await user.click(more)
      screen.getByRole('menuitem', { name: 'Open MD-7’s card over USB' }).focus()
      await user.keyboard('{Enter}')
      expect(
        await screen.findByText('Connected to your MD-7 over USB.', {}, { timeout: 5000 }),
      ).toBeTruthy()
      await user.click(screen.getByRole('button', { name: 'Disconnect' }))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull())
      expect(screen.queryByText('Connected to your MD-7 over USB.')).toBeNull()
    })

    it('says in words when no MD-7 is plugged in', async () => {
      const device = renderUsb()
      device.md7.disconnect()
      const user = userEvent.setup()
      await user.click(
        await screen.findByRole('button', { name: 'More set and card actions' }, { timeout: 5000 }),
      )
      await user.click(screen.getByRole('menuitem', { name: 'Open MD-7’s card over USB' }))
      expect(await screen.findByText(/No MD-7 was found on USB/)).toBeTruthy()
    })
  })
})
