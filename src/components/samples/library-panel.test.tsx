import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { countTags } from '@/lib/workspace/tags'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'
import { LibraryPanel } from './library-panel'
import type { AuditionController } from './types'

const sample = (id: string, name: string): LibrarySample => ({
  id,
  name,
  source: { fileName: `${name}.wav`, info: null },
  md7: {
    info: { sampleRate: 48000, channels: 1, frames: 48000 } as LibrarySample['md7']['info'],
    bytes: 96044,
  },
  tags: [],
  addedAt: 0,
})

const samples = [sample('a', 'Kick'), sample('b', 'Snare'), sample('c', 'Hat')]

const state = (
  list: LibrarySample[],
  items: ImportState['items'] = [],
  query: SampleQuery = {},
): ImportState => ({
  items,
  progress: { finished: 0, total: 0 },
  busy: false,
  samples: list,
  tags: countTags(list),
  query,
  error: null,
})

const actions = (): ImportActions => ({
  add: vi.fn(),
  clearFinished: vi.fn(),
  setQuery: vi.fn(),
  refresh: vi.fn(async () => {}),
  removeSample: vi.fn(async () => true),
  removeSamples: vi.fn(async () => 0),
  tagSamples: vi.fn(async () => 0),
})

const audition = {
  state: { playing: null },
  actions: { stop: vi.fn(), playSample: vi.fn(async () => {}) },
} as unknown as AuditionController

const rows = (free: number[]) =>
  free.map((slot) => ({ slot, record: null })) as unknown as SlotsState['rows']

function renderPanel(
  list: LibrarySample[],
  slots: SlotsState['rows'] | null = rows([267]),
  items: ImportState['items'] = [],
  query: SampleQuery = {},
) {
  const remove = actions()
  render(
    <DeviceProvider device={fakeDevice()}>
      <LibraryPanel
        state={state(list, items, query)}
        actions={remove}
        slots={slots}
        slotActions={{ assignSample: vi.fn(async () => true) } as unknown as SlotsActions}
        audition={audition}
        workspace={{ usage: null, snapshots: [], error: null }}
      />
    </DeviceProvider>,
  )
  return remove
}

describe('LibraryPanel', () => {
  afterEach(cleanup)

  it('picks the first sample and moves the pick with the arrow keys', async () => {
    renderPanel(samples)
    screen.getByRole('group', { name: 'Library samples' })
    expect(screen.getByRole('heading', { name: 'Kick' })).toBeTruthy()

    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: /^Kick/ }))
    await user.keyboard('{ArrowDown}')
    expect((screen.getByRole('radio', { name: /^Snare/ }) as HTMLInputElement).checked).toBe(true)
    screen.getByRole('heading', { name: 'Snare' })
    screen.getByRole('combobox', { name: 'Slot for Snare' })
  })

  it('picks the newest import', () => {
    const snare = samples[1]!
    const hat = samples[2]!
    renderPanel(samples, rows([267]), [
      { id: 0, fileName: 'Snare.wav', status: 'done', tags: [], sample: snare },
      { id: 1, fileName: 'Hat.wav', status: 'done', tags: [], sample: hat },
      { id: 2, fileName: 'Broken.wav', status: 'error', tags: [] },
    ])
    expect((screen.getByRole('radio', { name: /^Hat/ }) as HTMLInputElement).checked).toBe(true)
    screen.getByRole('heading', { name: 'Hat' })
  })

  it('asks before removing the picked sample', async () => {
    const remove = renderPanel(samples)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove Kick from the library' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove Kick?' })
    expect(remove.removeSample).not.toHaveBeenCalled()
    // The close button has focus, so Enter can't remove by accident.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(remove.removeSample).toHaveBeenCalledWith('a')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the sample when the question is closed', async () => {
    const remove = renderPanel(samples)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Remove Kick from the library' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(remove.removeSample).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('plays the picked sample from the round button beside its waveform', async () => {
    renderPanel(samples)
    const buttons = screen.getAllByRole('button', { name: 'Play Kick' })
    // One in the list, one beside the waveform.
    expect(buttons).toHaveLength(2)
    await userEvent.setup().click(buttons[1]!)
    expect(audition.actions.playSample).toHaveBeenCalledWith('a')
    await screen.findByText('No waveform for this sample.')
  })

  it('says what an edited sample was made from', () => {
    renderPanel([
      { ...sample('d', 'KICK-edit'), derivedFrom: { name: 'KICK', edits: [{ kind: 'reverse' }] } },
    ])
    expect(screen.getByText('Made from').nextElementSibling?.textContent).toBe('KICK')
  })

  it('asks for a card before offering slots', () => {
    renderPanel(samples, null)
    screen.getByText('Choose a set to put samples in slots.')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('makes the tick boxes one tab stop moved with the arrow keys, Home and End', async () => {
    renderPanel(samples)
    const user = userEvent.setup()
    const boxes = samples.map((item) => screen.getByRole('checkbox', { name: `Tick ${item.name}` }))
    expect(boxes.map((box) => box.tabIndex)).toEqual([0, -1, -1])
    boxes[0]!.focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(boxes[1])
    expect(boxes.map((box) => box.tabIndex)).toEqual([-1, 0, -1])
    await user.keyboard(' ')
    expect((boxes[1] as HTMLInputElement).checked).toBe(true)
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(boxes[2])
    await user.keyboard('{Home}{ArrowUp}')
    expect(document.activeElement).toBe(boxes[0])
    screen.getByText('1 ticked')
    screen.getByText('The 1 ticked sample')
  })

  it('ticks every sample shown at once, and shows a partial tick as mixed', async () => {
    renderPanel(samples)
    const user = userEvent.setup()
    const all = screen.getByRole('checkbox', { name: /^Tick all shown/ }) as HTMLInputElement
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    expect(all.indeterminate).toBe(true)
    await user.click(all)
    screen.getByText('The 3 ticked samples')
    await user.click(screen.getByRole('checkbox', { name: /^Tick all shown/ }))
    screen.getByText('All 3 samples shown')
  })

  it('removes only ticked samples, after asking and naming those a set uses', async () => {
    const remove = actions()
    vi.mocked(remove.removeSamples).mockResolvedValue(2)
    render(
      <DeviceProvider device={fakeDevice()}>
        <LibraryPanel
          state={state(samples)}
          actions={remove}
          slots={rows([267])}
          slotActions={{ assignSample: vi.fn(async () => true) } as unknown as SlotsActions}
          audition={audition}
          workspace={{ usage: null, snapshots: [], error: null }}
          usedIn={new Map([['c', 1]])}
        />
      </DeviceProvider>,
    )
    const user = userEvent.setup()
    const button = screen.getByRole('button', { name: 'Remove ticked' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(
      document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Tick samples in the list to remove them, or to act on just those.')
    await user.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Hat' }))
    await user.click(screen.getByRole('button', { name: 'Remove 2' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove 2 samples?' })
    expect(dialog.textContent).toContain('This deletes 2 samples, Kick and Hat,')
    expect(dialog.textContent).toContain('Hat is used by a set, which will be missing it.')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(remove.removeSamples).toHaveBeenCalledWith(['a', 'c'])
    await screen.findByText('Removed 2 samples.')
  })

  it('tags and untags the ticked samples, or all shown when none are ticked', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808'] },
      sample('b', 'Snare'),
      { ...sample('c', 'Hat'), tags: ['808', 'hats'] },
    ]
    const remove = renderPanel(tagged)
    vi.mocked(remove.tagSamples).mockResolvedValue(2)
    const user = userEvent.setup()
    const field = screen.getByRole('textbox', { name: 'Tag to add' })
    const add = screen.getByRole('button', { name: 'Tag 3' }) as HTMLButtonElement
    expect(add.disabled).toBe(true)
    await user.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    await user.type(field, 'kit{Enter}')
    expect(remove.tagSamples).toHaveBeenCalledWith(['a', 'b'], 'kit', true)
    await screen.findByText('Tagged 2 samples kit.')
    expect((field as HTMLInputElement).value).toBe('')

    // Only the tags the ticked samples have are offered to take off.
    const old = screen.getByRole('combobox', { name: 'Tag to take off' })
    expect(
      within(old)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['808'])
    await user.click(screen.getByRole('button', { name: 'Untag 2' }))
    expect(remove.tagSamples).toHaveBeenLastCalledWith(['a', 'b'], '808', false)
  })

  it('filters by tag chips, one tab stop moved with the arrow keys, Home and End', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808', 'Kits'] },
      { ...sample('b', 'Snare'), tags: ['909', 'kits'] },
    ]
    const remove = renderPanel(tagged)
    expect(screen.getByText('Tags').nextElementSibling?.textContent).toBe('808, Kits')
    const group = screen.getByRole('group', { name: 'Filter by tag' })
    const chips = within(group).getAllByRole('button')
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '808, 1 sample, not filtering',
      '909, 1 sample, not filtering',
      'Kits, 2 samples, not filtering',
    ])
    expect(chips.map((chip) => chip.tabIndex)).toEqual([0, -1, -1])
    expect(
      document.getElementById(chips[0].getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Enter or Space turns the tag to required, then excluded, then off.')

    const user = userEvent.setup()
    await user.click(screen.getByRole('searchbox', { name: 'Search the library' }))
    await user.tab()
    await user.tab()
    expect(document.activeElement).toBe(chips[0])
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(chips[1])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(chips[2])
    expect(chips.map((chip) => chip.tabIndex)).toEqual([-1, -1, 0])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(chips[0])
    await user.keyboard('{Enter}')
    expect(remove.setQuery).toHaveBeenLastCalledWith({ tags: ['808'] })
    await user.keyboard('{ArrowRight}{ }')
    expect(remove.setQuery).toHaveBeenLastCalledWith({ tags: ['909'] })
  })

  it('names required and excluded chips and clears them', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808'] },
      { ...sample('b', 'Snare'), tags: ['909', 'loop'] },
    ]
    const remove = renderPanel(tagged, rows([267]), [], {
      text: 'k',
      tags: ['808'],
      notTags: ['Loop', 'gone'],
    })
    const chips = within(screen.getByRole('group', { name: 'Filter by tag' })).getAllByRole(
      'button',
    )
    // A tag no sample carries any more stays while it filters, so it can be turned off.
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '808, 1 sample, required',
      '909, 1 sample, not filtering',
      'loop, 1 sample, excluded',
      'gone, 0 samples, excluded',
    ])
    const user = userEvent.setup()
    // Required moves on to excluded, and excluded to off.
    await user.click(chips[0])
    expect(remove.setQuery).toHaveBeenLastCalledWith({
      text: 'k',
      notTags: ['Loop', 'gone', '808'],
    })
    await user.click(chips[2])
    expect(remove.setQuery).toHaveBeenLastCalledWith({
      text: 'k',
      tags: ['808'],
      notTags: ['gone'],
    })
    await user.click(screen.getByRole('button', { name: 'Clear tag filters' }))
    expect(remove.setQuery).toHaveBeenLastCalledWith({ text: 'k' })
  })

  it('explains the empty library', () => {
    renderPanel([])
    screen.getByText(/No samples yet/)
    expect(screen.queryByRole('group', { name: 'Library samples' })).toBeNull()
  })
})
