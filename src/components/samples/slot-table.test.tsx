import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CardController } from '@/hooks/use-card'
import type { SlotsState } from '@/hooks/use-slots'
import { SlotTable } from './slot-table'
import type { AuditionController } from './types'

const record = {
  file: 'kits/808/KICK.wav',
  frames: 48000,
  sample_rate_hz: 48000,
  channels: 1,
  start: 0,
  end: 0,
}

const rows = [
  { slot: 258, record, displayName: 'KICK.wav', issues: [], kitKeys: [], semitones: 0, cents: 0 },
  { slot: 259, record: null, issues: [], kitKeys: [] },
  { slot: 260, record: null, issues: [], kitKeys: [] },
] as unknown as SlotsState['rows']

const audition = {
  state: { playing: null },
  actions: { stop: vi.fn(), playSlot: vi.fn(async () => {}) },
} as unknown as AuditionController

const card = { state: { store: null } } as unknown as CardController

function renderTable(onPick = vi.fn()) {
  render(
    <SlotTable
      card={card}
      rows={rows}
      audition={audition}
      onTrim={vi.fn()}
      onPick={onPick}
      onClear={vi.fn()}
    />,
  )
}

const slotRows = () => screen.getAllByRole('row').slice(1)

describe('SlotTable', () => {
  afterEach(cleanup)

  it('shows every slot, empty ones included, by default', () => {
    renderTable()
    expect(slotRows()).toHaveLength(3)
    expect(
      (screen.getByRole('switch', { name: /filled slots only/i }) as HTMLInputElement).checked,
    ).toBe(false)
  })

  it('filters to filled slots from the keyboard and back', async () => {
    const user = userEvent.setup()
    renderTable()
    const filter = screen.getByRole<HTMLInputElement>('switch', {
      name: /filled slots only/i,
    })

    await user.tab()
    expect(document.activeElement).toBe(filter)
    await user.keyboard(' ')
    expect(filter.checked).toBe(true)
    expect(slotRows()).toHaveLength(1)
    expect(screen.getByRole('rowheader').textContent).toBe('258')

    await user.keyboard(' ')
    expect(slotRows()).toHaveLength(3)
  })

  it('searches by slot number, name or file after the filter switch', async () => {
    const user = userEvent.setup()
    renderTable()
    const search = screen.getByRole('searchbox', { name: 'Search slots' })

    await user.tab()
    await user.tab()
    expect(document.activeElement).toBe(search)
    await user.keyboard('kick')
    expect(slotRows()).toHaveLength(1)
    expect(screen.getByRole('rowheader').textContent).toBe('258')

    await user.clear(search)
    await user.keyboard('260')
    expect(screen.getByRole('rowheader').textContent).toBe('260')

    await user.clear(search)
    await user.keyboard('snare')
    expect(screen.getByText('No slots match.')).toBeTruthy()
  })

  it('opens the assignment for an empty slot when its row is clicked, once', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    renderTable(onPick)

    await user.click(screen.getAllByText('Empty')[0]!)
    expect(onPick).toHaveBeenCalledExactlyOnceWith(259)

    onPick.mockClear()
    await user.click(screen.getByRole('button', { name: 'Slot 260 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Assign a file…' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith(260)

    onPick.mockClear()
    await user.click(screen.getByText('KICK.wav'))
    expect(onPick).not.toHaveBeenCalled()
  })
})
