import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SetController } from '@/hooks/use-set'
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
  {
    slot: 258,
    record,
    displayName: 'KICK.wav',
    issues: [],
    kitKeys: [0, 2],
    semitones: 0,
    cents: 0,
    favourite: true,
  },
  {
    slot: 261,
    record: { ...record, file: 'kits/808/SNARE.wav' },
    displayName: 'SNARE.wav',
    issues: [],
    kitKeys: [],
    semitones: -5,
    cents: -12,
    favourite: false,
  },
  { slot: 259, record: null, issues: [], kitKeys: [], favourite: false },
  { slot: 260, record: null, issues: [], kitKeys: [], favourite: false },
] as unknown as SlotsState['rows']

const audition = {
  state: { playing: null },
  actions: { stop: vi.fn(), playSlot: vi.fn(async () => {}) },
} as unknown as AuditionController

// KICK is a Library sample; SNARE came from the card and isn't.
const set = {
  state: { source: {}, files: { 'kits/808/kick.wav': 'kick-id' } },
} as unknown as SetController

function renderTable(onPick = vi.fn(), onFavourite = vi.fn(), onTrim = vi.fn(), onTags = vi.fn()) {
  render(
    <SlotTable
      set={set}
      rows={rows}
      audition={audition}
      onTrim={onTrim}
      onCloseEditor={vi.fn()}
      onPick={onPick}
      onClear={vi.fn()}
      onFavourite={onFavourite}
      onTags={onTags}
    />,
  )
}

const slotRows = () => screen.getAllByRole('row').slice(1)

describe('SlotTable', () => {
  afterEach(cleanup)

  it('shows every slot, empty ones included, by default', () => {
    renderTable()
    expect(slotRows()).toHaveLength(4)
    expect(screen.getByRole('status').textContent).toBe('4 slots (2 filled)')
    expect(
      (screen.getByRole('switch', { name: /filled slots only/i }) as HTMLInputElement).checked,
    ).toBe(false)
  })

  it('marks the kit keys a slot is on beside its file, with no column of its own', () => {
    renderTable()
    expect(screen.queryByRole('columnheader', { name: /keys/i })).toBeNull()
    const [kick, snare] = slotRows()
    expect(kick?.textContent).toContain('On C4, D4')
    expect(snare?.textContent).not.toContain('On ')
  })

  it('filters to filled slots from the keyboard and back', async () => {
    const user = userEvent.setup()
    renderTable()
    const filter = screen.getByRole<HTMLInputElement>('switch', {
      name: /filled slots only/i,
    })

    await user.tab() // past the info button
    await user.tab()
    expect(document.activeElement).toBe(filter)
    await user.keyboard(' ')
    expect(filter.checked).toBe(true)
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['258', '261'])

    await user.keyboard(' ')
    expect(slotRows()).toHaveLength(4)
  })

  it('searches by slot number, name or file after the filter switch', async () => {
    const user = userEvent.setup()
    renderTable()
    const search = screen.getByRole('searchbox', { name: 'Search slots' })

    await user.tab() // past the info button
    await user.tab()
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
    await user.keyboard('hat')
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

  it('opens the editor from a filled slot’s name, by click or keyboard', async () => {
    const user = userEvent.setup()
    const onTrim = vi.fn()
    const onPick = vi.fn()
    renderTable(onPick, vi.fn(), onTrim)
    const name = screen.getByRole('button', { name: 'KICK.wav: edit slot 258' })
    await user.click(name)
    expect(onTrim).toHaveBeenCalledExactlyOnceWith(258)
    expect(onPick).not.toHaveBeenCalled()
    screen.getByRole('button', { name: 'SNARE.wav: edit slot 261' }).focus()
    await user.keyboard('{Enter}')
    expect(onTrim).toHaveBeenLastCalledWith(261)
  })

  it('folds the editor out in a row beneath its slot, and its name closes it again', async () => {
    const onTrim = vi.fn()
    const onCloseEditor = vi.fn()
    render(
      <SlotTable
        set={set}
        rows={rows}
        audition={audition}
        expanded={{ slot: 258, content: <p>Editor for 258</p> }}
        onTrim={onTrim}
        onCloseEditor={onCloseEditor}
        onPick={vi.fn()}
        onClear={vi.fn()}
        onFavourite={vi.fn()}
        onTags={vi.fn()}
      />,
    )
    const fold = screen.getByText('Editor for 258').closest('tr')!
    expect(fold.previousElementSibling?.getAttribute('data-slot')).toBe('258')
    expect(fold.querySelector('td')?.colSpan).toBe(8)
    const name = screen.getByRole('button', { name: 'KICK.wav: edit slot 258' })
    expect(name.getAttribute('aria-expanded')).toBe('true')
    expect(name.getAttribute('aria-controls')).toBe(fold.id)
    const user = userEvent.setup()
    await user.click(name)
    expect(onCloseEditor).toHaveBeenCalledOnce()
    expect(onTrim).not.toHaveBeenCalled()
    // Another slot's name opens that one instead.
    await user.click(screen.getByRole('button', { name: 'SNARE.wav: edit slot 261' }))
    expect(onTrim).toHaveBeenCalledExactlyOnceWith(261)
  })

  it('gives empty slots one cell per column, so narrow tables can hide columns in every row', () => {
    renderTable()
    const cells = (row: HTMLElement) => row.querySelectorAll('th, td').length
    const [header, ...body] = screen.getAllByRole('row')
    const columns = cells(header)
    expect(body.map(cells)).toEqual(body.map(() => columns))
  })

  it('describes tuning in words', () => {
    renderTable()
    const snare = screen.getByRole('button', { name: 'SNARE.wav: edit slot 261' }).closest('tr')!
    expect(within(snare).getByText('5 semitones down')).toBeTruthy()
    expect(within(snare).getByText('12 cents flat')).toBeTruthy()
  })

  it('stars a filled slot from its star button or its menu', async () => {
    const user = userEvent.setup()
    const onFavourite = vi.fn()
    renderTable(vi.fn(), onFavourite)

    const kick = screen.getByRole('button', { name: 'Favourite KICK.wav' })
    const snare = screen.getByRole('button', { name: 'Favourite SNARE.wav' })
    expect(kick.getAttribute('aria-pressed')).toBe('true')
    expect(snare.getAttribute('aria-pressed')).toBe('false')
    // Empty slots have nothing to star.
    expect(screen.getAllByRole('button', { name: /^Favourite / })).toHaveLength(2)

    snare.focus()
    await user.keyboard('{Enter}')
    expect(onFavourite).toHaveBeenLastCalledWith(261)

    await user.click(screen.getByRole('button', { name: 'Slot 258 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove from favourites' }))
    expect(onFavourite).toHaveBeenLastCalledWith(258)
  })

  it('filters to favourites from the keyboard', async () => {
    const user = userEvent.setup()
    renderTable()
    const filter = screen.getByRole<HTMLInputElement>('switch', { name: 'Favourites only' })

    await user.tab() // past the info button
    await user.tab()
    await user.tab()
    expect(document.activeElement).toBe(filter)
    await user.keyboard(' ')
    expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['258'])
    expect(screen.getByRole('status').textContent).toBe('1 slot (1 filled)')
  })

  it('opens Tags… for a slot whose file is a Library sample, and says why not otherwise', async () => {
    const user = userEvent.setup()
    const onTags = vi.fn()
    renderTable(vi.fn(), vi.fn(), vi.fn(), onTags)

    await user.click(screen.getByRole('button', { name: 'Slot 258 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Tags…' }))
    expect(onTags).toHaveBeenCalledExactlyOnceWith(258, 'kick-id')

    await user.click(screen.getByRole('button', { name: 'Slot 261 actions' }))
    const item = screen.getByRole('menuitem', { name: 'Tags…' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Its file isn’t in the Library, so it can’t have tags.',
    )
    await user.click(item)
    expect(onTags).toHaveBeenCalledOnce()
  })
})
