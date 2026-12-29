import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { typicalCard } from '@/test/fixtures/cards'
import '@/test/all-screens'

async function openSlicer() {
  const device: FakeDevice = fakeDevice({
    seedSet: true,
    card: new MemoryCardStore(typicalCard().files),
  })
  // Seed the Set and the Library before the app lists the Library.
  await device.openCard()
  window.history.replaceState(null, '', '/samples')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('tab', { name: /^Library/ }, { timeout: 10_000 }))
  await user.click(await screen.findByRole('radio', { name: /^BREAK_96/ }))
  await user.click(screen.getByRole('button', { name: 'BREAK_96 actions' }))
  await user.click(screen.getByRole('menuitem', { name: 'Slice into kit…' }))
  const dialog = await screen.findByRole('dialog', { name: 'Slice BREAK_96 into a kit' })
  await within(dialog).findByRole('slider', { name: 'Start of piece 1' })
  return { device, user, dialog }
}

const description = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

const pieces = (dialog: HTMLElement) =>
  within(within(dialog).getByRole('radiogroup', { name: 'Pieces' })).getAllByRole('radio')

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

// Each test renders the whole app and imports its card as a Set first.
vi.setConfig({ testTimeout: 15_000 })

describe('LoopSlicer', () => {
  it('finds the hits and names every control', async () => {
    const { dialog } = await openSlicer()
    expect(within(dialog).getByRole('status').textContent).toMatch(
      /^Found \d+ hits\. Kept the 13 strongest\. 13 pieces, on C4–C5\.$/,
    )
    expect(within(dialog).getByRole('slider', { name: 'Sensitivity' })).toBeTruthy()
    expect(within(dialog).getByRole('button', { name: 'Snap to zero crossings' }).ariaPressed).toBe(
      'true',
    )
    expect(pieces(dialog)).toHaveLength(13)
    expect(pieces(dialog)[0].closest('label')?.textContent).toMatch(/^1 · C4 · \d+ ms$/)
    expect(within(dialog).getByRole('button', { name: 'Play piece 1' })).toBeTruthy()
    const make = within(dialog).getByRole('button', { name: 'Make kit' })
    expect(description(make)).toBe(
      'Adds each piece to the library and puts them on C4–C5, replacing what those keys play.',
    )
  })

  it('chooses pieces with the arrow keys, Home and End, and moves the chosen start', async () => {
    const { user, dialog } = await openSlicer()
    pieces(dialog)[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(pieces(dialog)[1]).toHaveProperty('checked', true)
    await user.keyboard('{End}')
    expect(pieces(dialog)[12]).toHaveProperty('checked', true)
    await user.keyboard('{Home}')
    expect(pieces(dialog)[0]).toHaveProperty('checked', true)
    await user.keyboard('{ArrowRight}{ArrowRight}')

    await user.tab()
    const slider = within(dialog).getByRole('slider', { name: 'Start of piece 3' })
    expect(document.activeElement).toBe(slider)
    const before = Number(slider.getAttribute('aria-valuenow'))
    await user.keyboard('{Shift>}{PageDown}{/Shift}')
    const after = Number(slider.getAttribute('aria-valuenow'))
    expect(after).toBeLessThan(before)
    expect(slider.getAttribute('aria-valuetext')).toMatch(/^[\d,]+ ms \([\d,]+ frames\)$/)
    await user.keyboard('{Home}')
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(
      Number(slider.getAttribute('aria-valuemin')),
    )
  })

  it('says why Split and Join can’t act, and joins and splits pieces', async () => {
    const { user, dialog } = await openSlicer()
    const split = within(dialog).getByRole('button', { name: 'Split piece' })
    const join = within(dialog).getByRole('button', { name: 'Join with previous' })
    expect(split.getAttribute('aria-disabled')).toBe('true')
    expect(description(split)).toBe('There are already 13 pieces, one for each kit key.')
    expect(join.getAttribute('aria-disabled')).toBe('true')
    expect(description(join)).toBe(
      'The first piece has no piece before it. Move its start instead.',
    )

    await user.click(pieces(dialog)[4])
    await user.click(join)
    expect(pieces(dialog)).toHaveLength(12)
    // Joined by hand, so the status no longer says which hits were kept.
    expect(within(dialog).getByRole('status').textContent).toMatch(
      /^Found \d+ hits\. 12 pieces, on C4–B4\.$/,
    )
    expect(pieces(dialog)[3]).toHaveProperty('checked', true)
    expect(split.getAttribute('aria-disabled')).toBeNull()
    await user.click(split)
    expect(pieces(dialog)).toHaveLength(13)
  })

  it('switches to equal parts from the keyboard and sets how many', async () => {
    const { user, dialog } = await openSlicer()
    const modes = within(dialog).getByRole('radiogroup', { name: 'Slice by' })
    const hits = within(modes).getByRole('radio', { name: 'Hits' })
    const equal = within(modes).getByRole('radio', { name: 'Equal parts' })
    const sensitivity = within(dialog).getByRole('slider', { name: 'Sensitivity' })
    const count = within(dialog).getByRole('slider', { name: 'Number of pieces' })
    const status = within(dialog).getByRole('status')
    expect(hits).toHaveProperty('checked', true)
    // The slider not in use keeps its place but is hidden, so it takes no focus.
    expect(count.closest('.invisible')).not.toBeNull()
    expect(sensitivity.closest('.invisible')).toBeNull()

    hits.focus()
    await user.keyboard('{ArrowRight}')
    expect(equal).toHaveProperty('checked', true)
    expect(document.activeElement).toBe(equal)
    expect(count.closest('.invisible')).toBeNull()
    expect(sensitivity.closest('.invisible')).not.toBeNull()
    expect(count).toMatchObject({ min: '1', max: '13', value: '8' })
    expect(description(count)).toBe(
      'Up to 13 for this loop. Changing it replaces points you moved.',
    )
    expect(pieces(dialog)).toHaveLength(8)
    expect(status.textContent).toBe('8 equal pieces, on C4–G4.')

    fireEvent.change(count, { target: { value: '4' } })
    expect(pieces(dialog)).toHaveLength(4)
    expect(status.textContent).toBe('4 equal pieces, on C4–D♯4.')

    // Parts are adjusted as hits are; once changed they're no longer called equal.
    await user.click(pieces(dialog)[1])
    await user.click(within(dialog).getByRole('button', { name: 'Split piece' }))
    expect(status.textContent).toBe('5 pieces, on C4–E4.')

    equal.focus()
    await user.keyboard('{Home}')
    expect(hits).toHaveProperty('checked', true)
    expect(pieces(dialog)).toHaveLength(13)
    await user.keyboard('{End}')
    expect(pieces(dialog)).toHaveLength(4)
  })

  it('makes the kit, closes, and says where the pieces went', async () => {
    const { user, dialog } = await openSlicer()
    await user.click(within(dialog).getByRole('button', { name: 'Make kit' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(
      await screen.findByText('Made 13 samples from BREAK_96 and put them on C4–C5.'),
    ).toBeTruthy()
    expect(await screen.findByRole('radio', { name: /^BREAK_96-13/ })).toBeTruthy()
  })

  it('closes with the close button without changing anything', async () => {
    const { user, dialog } = await openSlicer()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByRole('radio', { name: /^BREAK_96-01/ })).toBeNull()
  })
})
