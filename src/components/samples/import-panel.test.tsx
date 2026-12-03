import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import type { LibrarySample } from '@/lib/workspace/types'
import { ImportPanel } from './import-panel'

const sample = (id: string) => ({ id }) as LibrarySample

function state(items: ImportState['items']): ImportState {
  const finished = items.filter((item) => item.status === 'done' || item.status === 'error').length
  return {
    items,
    progress: { finished, total: items.length },
    busy: finished < items.length,
    samples: [],
    query: {},
    error: null,
  }
}

const actions = (): ImportActions => ({
  add: vi.fn(),
  clearFinished: vi.fn(),
  setQuery: vi.fn(),
  refresh: vi.fn(async () => {}),
  removeSample: vi.fn(async () => true),
})

const slotActions = (): SlotsActions =>
  ({ assignSample: vi.fn(async () => true) }) as unknown as SlotsActions

const rows = (free: number[], used: number[] = []) =>
  [
    ...used.map((slot) => ({ slot, record: {} })),
    ...free.map((slot) => ({ slot, record: null })),
  ] as unknown as SlotsState['rows']

const done: ImportState['items'] = [
  { id: 0, fileName: 'kick.wav', status: 'done', copied: true, sample: sample('a') },
  { id: 1, fileName: 'snare.aif', status: 'done', sample: sample('b') },
  { id: 2, fileName: 'pad.flac', status: 'error', error: 'convert.decode' as never },
]

describe('ImportPanel', () => {
  afterEach(cleanup)

  it('explains the steps while the tray is empty', () => {
    render(
      <ImportPanel
        state={state([])}
        actions={actions()}
        slots={null}
        slotActions={slotActions()}
        onFirstImport={() => {}}
      />,
    )
    screen.getByText('Here’s how it works:')
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    screen.getByLabelText('Choose files or zips')
    screen.getByLabelText('Choose a folder')
  })

  it('shows the processing options all the time', async () => {
    render(
      <ImportPanel
        state={state([])}
        actions={actions()}
        slots={null}
        slotActions={slotActions()}
        onFirstImport={() => {}}
      />,
    )
    screen.getByRole('group', { name: 'Processing' })
    const mono = screen.getByRole('checkbox', { name: 'Mix to mono' })
    await userEvent.setup().click(mono)
    expect((mono as HTMLInputElement).checked).toBe(true)
  })

  it('labels each file and puts the new samples in free slots', async () => {
    const slots = slotActions()
    render(
      <ImportPanel
        state={state(done)}
        actions={actions()}
        slots={rows([260, 261])}
        slotActions={slots}
        onFirstImport={() => {}}
      />,
    )
    const queue = screen.getByRole('list', { name: 'Import queue' })
    expect(queue.textContent).toContain('Ready as-is')
    expect(queue.textContent).toContain('Converted')
    expect(queue.textContent).toContain('Failed')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Add 2 to free slots' }))
    expect(slots.assignSample).toHaveBeenCalledWith(260, 'a')
    expect(slots.assignSample).toHaveBeenCalledWith(261, 'b')
    await screen.findByText(/Added 2 samples to the card/)
    expect(screen.queryByRole('button', { name: /to free slots?$/ })).toBeNull()
  })

  it('says why it can’t place samples when the card is full', () => {
    render(
      <ImportPanel
        state={state(done)}
        actions={actions()}
        slots={rows([], [260])}
        slotActions={slotActions()}
        onFirstImport={() => {}}
      />,
    )
    const button = screen.getByRole('button', { name: 'Add 2 to free slots' })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    const hint = document.getElementById(button.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toBe('Every slot on the card is in use.')
  })

  it('points to opening a card when none is open', () => {
    render(
      <ImportPanel
        state={state(done)}
        actions={actions()}
        slots={null}
        slotActions={slotActions()}
        onFirstImport={() => {}}
      />,
    )
    screen.getByText(/Open a card to put these in slots/)
    expect(screen.queryByRole('button', { name: /to free slots?$/ })).toBeNull()
  })
})
