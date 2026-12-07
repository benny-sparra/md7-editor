import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { countFacets, countRoles } from '@/lib/workspace/tags'
import type { LibrarySample } from '@/lib/workspace/types'
import { ImportPanel } from './import-panel'

const sample = (id: string) => ({ id }) as LibrarySample

function state(items: ImportState['items']): ImportState {
  const finished = items.filter((item) =>
    ['done', 'duplicate', 'error'].includes(item.status),
  ).length
  return {
    items,
    progress: { finished, total: items.length },
    busy: finished < items.length,
    samples: [],
    tags: [],
    facets: [],
    roles: countRoles([], {}),
    facetCounts: countFacets([], {}),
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
  removeSamples: vi.fn(async () => 0),
  tagSamples: vi.fn(async () => 0),
  setRole: vi.fn(async () => 0),
  acceptSuggestedRoles: vi.fn(async () => 0),
})

const slotActions = (): SlotsActions =>
  ({ assignSample: vi.fn(async () => true) }) as unknown as SlotsActions

const rows = (free: number[], used: number[] = []) =>
  [
    ...used.map((slot) => ({ slot, record: {} })),
    ...free.map((slot) => ({ slot, record: null })),
  ] as unknown as SlotsState['rows']

const done: ImportState['items'] = [
  { id: 0, fileName: 'kick.wav', status: 'done', tags: [], copied: true, sample: sample('a') },
  { id: 1, fileName: 'snare.aif', status: 'done', tags: [], sample: sample('b') },
  { id: 2, fileName: 'pad.flac', status: 'error', tags: [], error: 'convert.decode' as never },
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
    await screen.findByText(/Added 2 samples to the set/)
    expect(screen.queryByRole('button', { name: /to free slots?$/ })).toBeNull()
  })

  it('says when a file was already in the Library, and shows the tags each file got', async () => {
    const slots = slotActions()
    const kick = { id: 'a', name: 'Kick 808' } as LibrarySample
    render(
      <ImportPanel
        state={state([
          {
            id: 0,
            fileName: 'kick copy.wav',
            status: 'duplicate',
            tags: ['Kits', '808'],
            sample: kick,
          },
          // The same file twice in one tray is one sample, placed once.
          { id: 1, fileName: 'kick again.wav', status: 'duplicate', tags: [], sample: kick },
        ])}
        actions={actions()}
        slots={rows([260])}
        slotActions={slots}
        onFirstImport={() => {}}
      />,
    )
    const queue = screen.getByRole('list', { name: 'Import queue' })
    expect(queue.textContent).toContain('Already in Library')
    expect(queue.textContent).toContain('Already in the Library as Kick 808')
    expect(queue.textContent).toContain('Tags: Kits, 808')
    // It's part of the batch, so it goes in a slot with the rest.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add 1 to a free slot' }))
    expect(slots.assignSample).toHaveBeenCalledWith(260, 'a')
    expect(slots.assignSample).toHaveBeenCalledTimes(1)
  })

  it('tags a picked folder’s files with the batch tags and their folders', async () => {
    const add = actions()
    const onFirstImport = vi.fn()
    render(
      <ImportPanel
        state={state([])}
        actions={add}
        slots={null}
        slotActions={slotActions()}
        onFirstImport={onFirstImport}
      />,
    )
    const user = userEvent.setup()
    screen.getByRole('group', { name: 'Tags' })
    const folders = screen.getByRole('checkbox', {
      name: 'Also tag each file with the folders it came from',
    }) as HTMLInputElement
    expect(folders.checked).toBe(true)
    const field = screen.getByRole('textbox', { name: 'Tag every file in this import' })
    expect(field.getAttribute('aria-describedby')).toBeTruthy()
    await user.type(field, 'drums, 808')
    const kick = new File(['x'], 'kick.wav', { type: 'audio/wav' })
    Object.defineProperty(kick, 'webkitRelativePath', { value: 'Kits/808/kick.wav' })
    await user.upload(screen.getByLabelText('Choose a folder'), kick)
    await vi.waitFor(() => expect(add.add).toHaveBeenCalled())
    const [files, options] = vi.mocked(add.add).mock.calls[0]!
    expect([...files].map((file) => [file.name, file.path])).toEqual([
      ['kick.wav', 'Kits/808/kick.wav'],
    ])
    expect(options).toMatchObject({
      tags: ['drums', ' 808'],
      folderTags: true,
      suggestRoles: true,
    })

    await user.click(folders)
    await user.click(
      screen.getByRole('checkbox', {
        name: 'Give each file the role its name suggests, such as kick or snare',
      }),
    )
    await user.upload(screen.getByLabelText('Choose files or zips'), new File(['y'], 'hat.wav'))
    await vi.waitFor(() => expect(add.add).toHaveBeenCalledTimes(2))
    expect(vi.mocked(add.add).mock.calls[1]![1]).toMatchObject({
      folderTags: false,
      suggestRoles: false,
    })
  })

  it('tags everything the tray brought in from Tag these…, and shows each file’s tags', async () => {
    const add = actions()
    vi.mocked(add.tagSamples).mockResolvedValue(2)
    const items: ImportState['items'] = [
      { ...done[0]!, sample: { ...sample('a'), tags: ['808'] } },
      { ...done[1]!, sample: { ...sample('b'), tags: [] } },
      done[2]!,
    ]
    render(
      <ImportPanel
        state={{ ...state(items), tags: [{ tag: '808', count: 1 }] }}
        actions={add}
        slots={null}
        slotActions={slotActions()}
        onFirstImport={vi.fn()}
      />,
    )
    const user = userEvent.setup()
    expect(screen.getByRole('list', { name: 'Import queue' }).textContent).toContain('Tags: 808')
    // The button's text is its name.
    await user.click(screen.getByRole('button', { name: 'Tag these 2…' }))
    const popover = screen.getByRole('dialog', {
      name: 'Tags for the 2 samples this import brought in',
    })
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: '808' })
    expect(box.indeterminate).toBe(true)
    await user.click(box)
    expect(add.tagSamples).toHaveBeenCalledWith(['a', 'b'], '808', true)
    expect(popover.textContent).toContain('Tagged 2 samples 808.')
  })

  it('lists the role each file was given', () => {
    render(
      <ImportPanel
        state={state([
          { id: 0, fileName: 'Kick.wav', status: 'queued', tags: [], role: 'kick' },
          {
            id: 1,
            fileName: 'x.wav',
            status: 'done',
            tags: [],
            sample: { ...sample('x'), role: 'clap' },
          },
          { id: 2, fileName: 'y.wav', status: 'done', tags: [], sample: sample('y') },
        ])}
        actions={actions()}
        slots={null}
        slotActions={slotActions()}
        onFirstImport={() => {}}
      />,
    )
    expect(screen.getAllByText(/^Role: /).map((line) => line.textContent)).toEqual([
      'Role: Kick',
      'Role: Clap',
    ])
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
    expect(hint?.textContent).toBe('Every slot in this set is in use.')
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
    screen.getByText(/Choose a set to put these in slots/)
    expect(screen.queryByRole('button', { name: /to free slots?$/ })).toBeNull()
  })
})
