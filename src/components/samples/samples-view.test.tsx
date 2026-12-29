import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SetController } from '@/hooks/use-set'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { readWavInfo } from '@/lib/wav/read'
import { countFacets, countKeys, countRoles, countTags, facetTags } from '@/lib/workspace/tags'
import { matchesQuery } from '@/lib/workspace/samples-shared'
import type { LibrarySample, SampleQuery } from '@/lib/workspace/types'
import { drum, type DrumVoice } from '@/test/fixtures/drums'
import { audioWav, md7Wav } from '@/test/fixtures/wav'
import { SamplesView } from './samples-screen'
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
  total: list.length,
  samples: list,
  tags: countTags(list),
  facets: facetTags(list, query),
  roles: countRoles(list, query),
  facetCounts: countFacets(list, query),
  keys: countKeys(list, query),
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
  setRole: vi.fn(async () => 0),
  setMusic: vi.fn(async () => true),
  acceptSuggestedRoles: vi.fn(async () => 0),
})

const audition = {
  state: { playing: null, error: null },
  actions: {
    stop: vi.fn(),
    playSample: vi.fn(async () => {}),
    playSlot: vi.fn(async () => {}),
    position: () => null,
  },
} as unknown as AuditionController

const rows = (free: number[]) =>
  free.map((slot) => ({ slot, record: null })) as unknown as SlotsState['rows']

/** An active Set with nothing in its slots, or none at all. */
const activeSet = (ready: boolean) =>
  ({
    state: {
      status: ready ? 'ready' : 'none',
      id: ready ? 'set' : null,
      files: {},
      source: null,
      info: { kit: [] },
    },
    actions: { edit: vi.fn() },
  }) as unknown as SetController

function view(
  list: LibrarySample[],
  slots: SlotsState['rows'] | null,
  library: ImportActions,
  {
    items = [],
    query = {},
    usedIn,
    total,
    onImport = vi.fn(),
  }: {
    items?: ImportState['items']
    query?: SampleQuery
    usedIn?: ReadonlyMap<string, number>
    total?: number
    onImport?: () => void
  } = {},
) {
  return (
    <SamplesView
      card={null}
      set={activeSet(slots !== null)}
      usedIn={usedIn}
      slots={{
        state: { rows: slots ?? [], error: null },
        actions: {
          assignSample: vi.fn(async () => true),
          toggleFavourite: vi.fn(async () => true),
          clear: vi.fn(),
        } as unknown as SlotsActions,
      }}
      imports={{
        state: { ...state(list, items, query), ...(total === undefined ? {} : { total }) },
        actions: library,
      }}
      audition={audition}
      onRecord={vi.fn()}
      recorded={null}
      onRecordedOpened={vi.fn()}
      onImport={onImport}
      added={0}
    />
  )
}

function renderPanel(
  list: LibrarySample[],
  slots: SlotsState['rows'] | null = rows([267]),
  items: ImportState['items'] = [],
  query: SampleQuery = {},
  device: FakeDevice = fakeDevice(),
) {
  const library = actions()
  render(
    <DeviceProvider device={device}>{view(list, slots, library, { items, query })}</DeviceProvider>,
  )
  return library
}

describe('SamplesView Library', () => {
  afterEach(cleanup)

  it('picks the first sample and moves the pick with the arrow keys', async () => {
    renderPanel(samples)
    screen.getByRole('group', { name: 'Samples' })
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
    await user.click(screen.getByRole('button', { name: 'Kick actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }))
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
    await user.click(screen.getByRole('button', { name: 'Kick actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Remove…' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(remove.removeSample).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('plays the chosen sample from the round button under its wave', async () => {
    renderPanel(samples)
    const buttons = screen.getAllByRole('button', { name: 'Play Kick' })
    // One under the chosen sample's wave, one in the list.
    expect(buttons).toHaveLength(2)
    await userEvent.setup().click(buttons[0]!)
    expect(audition.actions.playSample).toHaveBeenCalledWith('a')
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
    expect(screen.queryByRole('combobox', { name: /^Slot for/ })).toBeNull()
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
    screen.getByRole('toolbar', { name: 'Actions for the 1 ticked sample' })
  })

  it('shows the actions bar only while samples are ticked, one tab stop moved with the arrows', async () => {
    renderPanel(samples)
    const user = userEvent.setup()
    screen.getByText('3 samples')
    expect(screen.queryByRole('toolbar')).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    const bar = screen.getByRole('toolbar', { name: 'Actions for the 1 ticked sample' })
    const buttons = within(bar).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual([
      'Add to slots',
      'Export',
      'Tags…',
      'Role',
      'Remove…',
    ])
    expect(buttons.map((button) => button.tabIndex)).toEqual([0, -1, -1, -1, -1])
    buttons[0]!.focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(buttons[1])
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(buttons[4])
    await user.keyboard('{Home}')
    expect(document.activeElement).toBe(buttons[0])
    await user.click(screen.getByRole('button', { name: 'Untick all' }))
    expect(screen.queryByRole('toolbar')).toBeNull()
    expect((screen.getByRole('checkbox', { name: 'Tick Kick' }) as HTMLInputElement).checked).toBe(
      false,
    )
  })

  it('ticks every sample shown at once, and shows a partial tick as mixed', async () => {
    renderPanel(samples)
    const user = userEvent.setup()
    const all = screen.getByRole('checkbox', { name: /^Tick all shown/ }) as HTMLInputElement
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    expect(all.indeterminate).toBe(true)
    await user.click(all)
    screen.getByRole('toolbar', { name: 'Actions for the 3 ticked samples' })
    await user.click(screen.getByRole('checkbox', { name: /^Tick all shown/ }))
    screen.getByText('3 samples')
  })

  it('removes only ticked samples, after asking and naming those a set uses', async () => {
    const remove = actions()
    vi.mocked(remove.removeSamples).mockResolvedValue(2)
    render(
      <DeviceProvider device={fakeDevice()}>
        {view(samples, rows([267]), remove, { usedIn: new Map([['c', 1]]) })}
      </DeviceProvider>,
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Hat' }))
    const bar = screen.getByRole('toolbar', { name: 'Actions for the 2 ticked samples' })
    await user.click(within(bar).getByRole('button', { name: 'Remove…' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove 2 samples?' })
    expect(dialog.textContent).toContain('This deletes 2 samples, Kick and Hat,')
    expect(dialog.textContent).toContain('Hat is used by a set, which will be missing it.')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    expect(remove.removeSamples).toHaveBeenCalledWith(['a', 'c'])
    await screen.findByText('Removed 2 samples.')
  })

  it('tags and untags the ticked samples from the Tags popover', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808'] },
      sample('b', 'Snare'),
      { ...sample('c', 'Hat'), tags: ['808', 'hats'] },
    ]
    const remove = renderPanel(tagged)
    vi.mocked(remove.tagSamples).mockResolvedValue(2)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    const trigger = screen.getByRole('button', { name: 'Tags for the 2 ticked samples' })
    await user.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    const popover = screen.getByRole('dialog', { name: 'Tags for the 2 ticked samples' })
    const field = within(popover).getByRole('textbox', { name: 'New tag' })
    expect(document.activeElement).toBe(field)
    expect(within(popover).queryByRole('button', { name: /^Add tag/ })).toBeNull()
    await user.type(field, 'kit')
    within(popover).getByRole('button', { name: 'Add tag “kit”' })
    await user.keyboard('{Enter}')
    expect(remove.tagSamples).toHaveBeenCalledWith(['a', 'b'], 'kit', true)
    await screen.findByText('Tagged 2 samples kit.')
    expect((field as HTMLInputElement).value).toBe('')

    // Every tag is offered: ticked when they all have it, mixed when some do.
    const eight = within(popover).getByRole('checkbox', { name: '808' }) as HTMLInputElement
    const hats = within(popover).getByRole('checkbox', { name: 'hats' }) as HTMLInputElement
    expect([eight.checked, eight.indeterminate]).toEqual([false, true])
    expect([hats.checked, hats.indeterminate]).toEqual([false, false])
    await user.click(eight)
    expect(remove.tagSamples).toHaveBeenLastCalledWith(['a', 'b'], '808', true)
  })

  it('takes a tag off every ticked sample when they all have it', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808'] },
      { ...sample('b', 'Snare'), tags: ['808'] },
    ]
    const remove = renderPanel(tagged)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: /^Tick all shown/ }))
    await user.click(screen.getByRole('button', { name: 'Tags for the 2 ticked samples' }))
    const eight = screen.getByRole('checkbox', { name: '808' }) as HTMLInputElement
    expect(eight.checked).toBe(true)
    await user.click(eight)
    expect(remove.tagSamples).toHaveBeenCalledWith(['a', 'b'], '808', false)
  })

  it('treats one tag in two cases as one tick box in the Tags popover', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['Kits'] },
      { ...sample('b', 'Snare'), tags: ['kits'] },
    ]
    renderPanel(tagged)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: /^Tick all shown/ }))
    await user.click(screen.getByRole('button', { name: 'Tags for the 2 ticked samples' }))
    const popover = screen.getByRole('dialog', { name: 'Tags for the 2 ticked samples' })
    const boxes = within(popover).getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes.map((box) => [box.labels?.[0]?.textContent, box.checked])).toEqual([
      ['Kits', true],
    ])
  })

  it('offers Tags… on each row, a tab stop only on the chosen row', async () => {
    const tagged = [{ ...sample('a', 'Kick'), tags: ['808'] }, sample('b', 'Snare')]
    const remove = renderPanel(tagged)
    const user = userEvent.setup()
    const list = screen.getByRole('group', { name: 'Samples' })
    const kick = within(list).getByRole('button', { name: 'Tags for Kick' })
    const snare = within(list).getByRole('button', { name: 'Tags for Snare' })
    expect(kick.textContent).toBe('Tags…')
    expect([kick.tabIndex, snare.tabIndex]).toEqual([0, -1])

    await user.click(snare)
    const popover = screen.getByRole('dialog', { name: 'Tags for Snare' })
    const box = within(popover).getByRole('checkbox', { name: '808' }) as HTMLInputElement
    expect(box.checked).toBe(false)
    await user.click(box)
    expect(remove.tagSamples).toHaveBeenCalledWith(['b'], '808', true)

    await user.click(within(list).getByText('Snare'))
    expect([kick.tabIndex, snare.tabIndex]).toEqual([-1, 0])
  })

  it('says how tags help when there are none, with Tags… for the picked or ticked samples', async () => {
    const remove = renderPanel(samples)
    const user = userEvent.setup()
    screen.getByText('No tags yet. Tag samples to find them quickly and fill kits from them.')
    const filters = screen.getByText(/^No tags yet/).parentElement!
    await user.click(within(filters).getByRole('button', { name: 'Tags for Kick' }))
    await user.keyboard('drums{Enter}')
    expect(remove.tagSamples).toHaveBeenCalledWith(['a'], 'drums', true)

    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('checkbox', { name: 'Tick Snare' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Hat' }))
    within(filters).getByRole('button', { name: 'Tags for the 2 ticked samples' })
  })

  it('filters by tag chips, one tab stop moved with the arrow keys, Home and End', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808', 'Kits'] },
      { ...sample('b', 'Snare'), tags: ['909', 'kits'] },
    ]
    const remove = renderPanel(tagged)
    const group = screen.getByRole('group', { name: 'Filter by tag' })
    // Most used first.
    const chips = within(group).getAllByRole('button', { name: /, \d+ samples?, / })
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      'Kits, 2 samples, not filtering',
      '808, 1 sample, not filtering',
      '909, 1 sample, not filtering',
    ])
    expect(chips.map((chip) => chip.tabIndex)).toEqual([0, -1, -1])
    expect(
      document.getElementById(chips[0].getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Enter or Space requires the tag; minus or Delete excludes it.')
    // Each chip's exclude button is there for screen readers but out of the tab order.
    const excludes = within(group).getAllByRole('button', { name: /^Exclude / })
    expect(excludes.map((button) => [button.textContent, button.tabIndex])).toEqual([
      ['', -1],
      ['', -1],
      ['', -1],
    ])
    expect(excludes[0].getAttribute('aria-pressed')).toBe('false')

    const user = userEvent.setup()
    screen.getByRole('combobox', { name: 'Filter by role' }).focus()
    // Past Filters and the Library's menu.
    await user.tab()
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
    expect(remove.setQuery).toHaveBeenLastCalledWith({ tags: ['Kits'] })
    await user.keyboard('{ArrowRight}{ }')
    expect(remove.setQuery).toHaveBeenLastCalledWith({ tags: ['808'] })
    await user.keyboard('-')
    expect(remove.setQuery).toHaveBeenLastCalledWith({ notTags: ['808'] })
    await user.keyboard('{ArrowRight}{Delete}')
    expect(remove.setQuery).toHaveBeenLastCalledWith({ notTags: ['909'] })
    await user.click(excludes[0])
    expect(remove.setQuery).toHaveBeenLastCalledWith({ notTags: ['Kits'] })
  })

  it('names required and excluded chips, toggles each on its own and clears them', async () => {
    const tagged = [
      { ...sample('a', 'Kick'), tags: ['808'] },
      { ...sample('b', 'Snare'), tags: ['909', 'loop'] },
    ]
    const remove = renderPanel(tagged, rows([267]), [], {
      text: 'k',
      tags: ['808'],
      notTags: ['Loop', 'gone'],
    })
    const group = screen.getByRole('group', { name: 'Filter by tag' })
    const chips = within(group).getAllByRole('button', { name: /, \d+ samples?, / })
    // A tag no sample carries any more stays while it filters, so it can be turned off. Counts
    // follow the other filters: with the text "k", nothing tagged 909 or loop is left.
    expect(chips.map((chip) => chip.getAttribute('aria-label'))).toEqual([
      '808, 1 sample, required',
      '909, 0 samples, not filtering',
      'loop, 0 samples, excluded',
      'gone, 0 samples, excluded',
    ])
    // Only an unset chip that would leave nothing is dimmed, and says so.
    expect(chips.map((chip) => chip.getAttribute('aria-describedby')?.split(' ').length)).toEqual([
      1, 2, 1, 1,
    ])
    expect(
      document.getElementById(chips[1].getAttribute('aria-describedby')?.split(' ')[1] ?? '')
        ?.textContent,
    ).toBe('No samples match the other filters with this tag.')
    expect(
      within(group).getByRole('button', { name: 'Exclude loop' }).getAttribute('aria-pressed'),
    ).toBe('true')

    const user = userEvent.setup()
    // A click toggles required; excluding a required tag moves it to excluded.
    await user.click(chips[0])
    expect(remove.setQuery).toHaveBeenLastCalledWith({ text: 'k', notTags: ['Loop', 'gone'] })
    await user.click(within(group).getByRole('button', { name: 'Exclude 808' }))
    expect(remove.setQuery).toHaveBeenLastCalledWith({
      text: 'k',
      notTags: ['Loop', 'gone', '808'],
    })
    await user.click(within(group).getByRole('button', { name: 'Exclude loop' }))
    expect(remove.setQuery).toHaveBeenLastCalledWith({
      text: 'k',
      tags: ['808'],
      notTags: ['gone'],
    })
    await user.click(chips[2])
    expect(remove.setQuery).toHaveBeenLastCalledWith({
      text: 'k',
      tags: ['808', 'loop'],
      notTags: ['gone'],
    })
    await user.click(screen.getByRole('button', { name: 'Clear tag filters' }))
    expect(remove.setQuery).toHaveBeenLastCalledWith({ text: 'k' })
  })

  it('shows the 12 most used tags and the rest under More tags…', async () => {
    // Tag n is on 20 - n samples, so tag 0 is the most used.
    const many = Array.from({ length: 20 }, (_, index) => ({
      ...sample(`s${index}`, `Sample ${index}`),
      tags: Array.from({ length: Math.min(index + 1, 15) }, (_unused, tag) => `tag ${tag}`),
    }))
    const remove = renderPanel(many)
    const group = screen.getByRole('group', { name: 'Filter by tag' })
    const chips = within(group).getAllByRole('button', { name: /, \d+ samples?, / })
    expect(chips).toHaveLength(12)
    expect(chips[0].getAttribute('aria-label')).toBe('tag 0, 20 samples, not filtering')
    expect(chips[11].getAttribute('aria-label')).toBe('tag 11, 9 samples, not filtering')

    const user = userEvent.setup()
    await user.click(within(group).getByRole('button', { name: 'More tags…' }))
    const more = screen.getByRole('dialog', { name: '3 more tags' })
    const options = within(more).getAllByRole('button')
    expect(options.map((option) => option.getAttribute('aria-label'))).toEqual([
      'tag 12, 8 samples',
      'tag 13, 7 samples',
      'tag 14, 6 samples',
    ])
    expect(options.map((option) => option.tabIndex)).toEqual([0, -1, -1])
    options[0].focus()
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(options[2])
    await user.type(within(more).getByRole('searchbox', { name: 'Filter tags' }), '13')
    expect(
      within(more)
        .getAllByRole('button')
        .map((option) => option.textContent),
    ).toEqual(['tag 137'])
    await user.click(within(more).getByRole('button', { name: 'tag 13, 7 samples' }))
    expect(remove.setQuery).toHaveBeenLastCalledWith({ tags: ['tag 13'] })
    // Chosen, it joins the row as a chip and stays there.
    expect(
      within(group).getByRole('button', { name: 'tag 13, 7 samples, not filtering' }),
    ).toBeTruthy()
  })

  it('edits a Library sample’s audio in a dialog and saves the result as a new sample', async () => {
    const device = fakeDevice()
    const bytes = md7Wav(4800)
    const header = readWavInfo(bytes, bytes.length)
    if (header.status !== 'ok') throw new Error('bad fixture')
    const kick = await device.library.add({
      name: 'Kick',
      fileName: 'Kick.wav',
      original: bytes,
      originalInfo: header.info,
      md7: bytes,
      md7Info: header.info,
    })
    const list = actions()
    render(<DeviceProvider device={device}>{view([kick], null, list)}</DeviceProvider>)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit audio of Kick…' }))
    const dialog = screen.getByRole('dialog', { name: 'Kick' })
    const editor = await within(dialog).findByRole('group', { name: 'Edit audio' })
    const save = within(editor).getByRole('button', { name: 'Save' })
    expect(save.getAttribute('aria-disabled')).toBe('true')

    await user.click(within(editor).getByRole('button', { name: 'Effects' }))
    await user.click(within(editor).getByRole('menuitem', { name: 'Reverse' }))
    expect(save.getAttribute('aria-disabled')).toBeNull()

    // Escape, or the close button, asks before losing the edit.
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    const confirm = screen.getByRole('dialog', { name: 'Discard unsaved edits?' })
    await user.click(within(confirm).getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('dialog', { name: 'Discard unsaved edits?' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Kick' })).toBe(dialog)

    await user.click(save)
    await screen.findByText('Saved the edit as Kick-edit.')
    expect(screen.queryByRole('dialog', { name: 'Kick' })).toBeNull()
    expect(list.refresh).toHaveBeenCalled()
    await waitFor(async () =>
      expect((await device.library.list()).map((item) => item.name).sort()).toEqual([
        'Kick',
        'Kick-edit',
      ]),
    )
  })

  it('closes the editor straight away when nothing changed', async () => {
    renderPanel(samples)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Edit audio of Kick…' }))
    const dialog = screen.getByRole('dialog', { name: 'Kick' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers to import while the library is empty, opening the Import dialog', async () => {
    const onImport = vi.fn()
    render(
      <DeviceProvider device={fakeDevice()}>
        {view([], null, actions(), { onImport })}
      </DeviceProvider>,
    )
    screen.getByText('No samples yet. Drop audio files anywhere on this screen, or import them.')
    expect(screen.queryByRole('group', { name: 'Samples' })).toBeNull()
    const user = userEvent.setup()
    const offer = screen.getByRole('button', { name: 'Import audio' })
    expect(offer.getAttribute('aria-haspopup')).toBe('dialog')
    offer.focus()
    await user.keyboard('{Enter}')
    expect(onImport).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Import…' }))
    expect(onImport).toHaveBeenCalledTimes(2)
  })

  it('keeps the search and filters when a search matches nothing', () => {
    render(
      <DeviceProvider device={fakeDevice()}>
        {view([], null, actions(), { query: { text: 'zzz' }, total: 3 })}
      </DeviceProvider>,
    )
    screen.getByText('No samples match the search and filters.')
    expect(
      (screen.getByRole('searchbox', { name: 'Search samples' }) as HTMLInputElement).value,
    ).toBe('zzz')
    screen.getByRole('button', { name: 'Filters' })
    expect(screen.queryByRole('button', { name: 'Import audio' })).toBeNull()
  })
})

describe('SamplesView roles and facets', () => {
  afterEach(cleanup)

  it('filters by role and by facets, the facets one tab stop', async () => {
    const spy = renderPanel(samples)
    const user = userEvent.setup()
    const role = screen.getByRole('combobox', { name: 'Filter by role' }) as HTMLSelectElement
    expect(Array.from(role.options, (option) => option.textContent).slice(0, 3)).toEqual([
      'Any role',
      'No role (3)',
      'Kick (0)',
    ])
    await user.selectOptions(role, 'none')
    expect(spy.setQuery).toHaveBeenLastCalledWith({ role: 'none' })

    expect(screen.queryByRole('group', { name: 'Filter by kind' })).toBeNull()
    const filters = screen.getByRole('button', { name: 'Filters' })
    expect(filters.getAttribute('aria-expanded')).toBe('false')
    filters.focus()
    await user.keyboard('{Enter}')
    expect(filters.getAttribute('aria-expanded')).toBe('true')

    const group = screen.getByRole('group', { name: 'Filter by kind' })
    const toggles = within(group).getAllByRole('button')
    expect(toggles.map((toggle) => toggle.getAttribute('aria-label'))).toEqual([
      'One-shots, 3 samples',
      'Loops, 0 samples',
      'Fits the patch sampler, 3 samples',
      'Mono, 3 samples',
      'Stereo, 0 samples',
      'Edited or sliced, 0 samples',
    ])
    expect(toggles.map((toggle) => toggle.tabIndex)).toEqual([0, -1, -1, -1, -1, -1])
    expect(toggles[0].getAttribute('aria-pressed')).toBe('false')
    toggles[0].focus()
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(toggles[5])
    await user.keyboard('{Home}{ArrowRight}')
    expect(document.activeElement).toBe(toggles[1])
    await user.keyboard('{Enter}')
    expect(spy.setQuery).toHaveBeenLastCalledWith({ facets: ['loop'] })
  })

  it('filters by tempo and key from the keyboard', async () => {
    const list = [
      { ...sample('a', 'Loop A'), music: { bpm: 93.5, key: { tonic: 9, minor: true } } },
      { ...sample('b', 'Loop B'), music: { bpm: 120, key: { tonic: 9 } } },
      sample('c', 'Kick'),
    ]
    const setQuery = vi.fn()
    function Live() {
      const [query, set] = useState<SampleQuery>({})
      setQuery.mockImplementation(set)
      const shown = list.filter((each) => matchesQuery(each, query))
      const library = { ...actions(), setQuery }
      return (
        <DeviceProvider device={device}>
          {view(shown, rows([267]), library, { query })}
        </DeviceProvider>
      )
    }
    const device = fakeDevice()
    render(<Live />)
    const user = userEvent.setup()
    screen.getByText('93.5 BPM · A minor · 1.00 s · 48 kHz · mono', { selector: 'li *' })
    await user.click(screen.getByRole('button', { name: 'Filters' }))
    const slowest = screen.getByRole('spinbutton', { name: 'Slowest tempo' }) as HTMLInputElement
    const fastest = screen.getByRole('spinbutton', { name: 'Fastest tempo' }) as HTMLInputElement
    expect(document.getElementById(slowest.getAttribute('aria-describedby')!)?.textContent).toBe(
      'In beats per minute, from 20 to 300, or empty.',
    )
    slowest.focus()
    await user.keyboard('90')
    expect(setQuery).toHaveBeenLastCalledWith({ bpm: { min: 90 } })
    await user.tab()
    expect(document.activeElement).toBe(fastest)
    // 1 and 10 aren't tempos, so the list doesn't empty on the way to 100.
    await user.keyboard('10')
    expect(setQuery).toHaveBeenLastCalledWith({ bpm: { min: 90 } })
    await user.keyboard('0')
    expect(setQuery).toHaveBeenLastCalledWith({ bpm: { min: 90, max: 100 } })
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('aria-label'))).toEqual([
      'Loop A',
    ])
    screen.getByRole('button', { name: 'Filters (1)' })

    // Cleared from elsewhere, as an import does.
    act(() => {
      setQuery({})
    })
    expect([slowest.value, fastest.value]).toEqual(['', ''])

    await user.tab()
    const key = screen.getByRole('combobox', { name: 'Filter by musical key' }) as HTMLSelectElement
    expect(document.activeElement).toBe(key)
    expect(Array.from(key.options, (option) => option.textContent)).toEqual([
      'Any musical key',
      'A (2)',
      'A minor (1)',
    ])
    await user.selectOptions(key, 'A minor (1)')
    expect(setQuery).toHaveBeenLastCalledWith({ key: { tonic: 9, minor: true } })
    await user.selectOptions(key, 'Any musical key')
    expect(setQuery).toHaveBeenLastCalledWith({})
  })

  it('sets the chosen sample’s tempo on Enter or on leaving, and its key', async () => {
    const list = [{ ...sample('a', 'Loop'), music: { bpm: 93.5, oneShot: false } }]
    const spy = renderPanel(list)
    const user = userEvent.setup()
    screen.getByText('Loop', { selector: 'dd' })
    const tempo = screen.getByRole('spinbutton', { name: 'Tempo of Loop' }) as HTMLInputElement
    expect(tempo.value).toBe('93.5')
    await user.clear(tempo)
    await user.type(tempo, '96{Enter}')
    expect(spy.setMusic).toHaveBeenLastCalledWith('a', { bpm: 96 })

    // Out of range: not saved, and put back on leaving.
    vi.mocked(spy.setMusic).mockClear()
    await user.clear(tempo)
    await user.type(tempo, '999{Enter}')
    expect(tempo.value).toBe('999')
    await user.tab()
    expect(spy.setMusic).not.toHaveBeenCalled()
    await waitFor(() => expect(tempo.value).toBe('93.5'))

    await user.clear(tempo)
    await user.tab()
    expect(spy.setMusic).toHaveBeenLastCalledWith('a', { bpm: null })

    const key = screen.getByRole('combobox', { name: 'Musical key of Loop' }) as HTMLSelectElement
    expect(key.options).toHaveLength(37)
    await user.selectOptions(key, 'F♯ minor')
    expect(spy.setMusic).toHaveBeenLastCalledWith('a', { key: { tonic: 6, minor: true } })
    await user.selectOptions(key, 'No musical key')
    expect(spy.setMusic).toHaveBeenLastCalledWith('a', { key: null })
  })

  it('turns a facet on in place of its partner, and off again', async () => {
    const spy = renderPanel(samples, rows([267]), [], { facets: ['one-shot', 'mono'] })
    const user = userEvent.setup()
    // With a filter on, they start open, and the button says how many are on.
    expect(screen.getByRole('button', { name: 'Filters (2)' }).getAttribute('aria-expanded')).toBe(
      'true',
    )
    const group = screen.getByRole('group', { name: 'Filter by kind' })
    const loop = within(group).getByRole('button', { name: /^Loops/ })
    await user.click(loop)
    expect(spy.setQuery).toHaveBeenLastCalledWith({ facets: ['mono', 'loop'] })
    const mono = within(group).getByRole('button', { name: /^Mono/ })
    expect(mono.getAttribute('aria-pressed')).toBe('true')
    await user.click(mono)
    expect(spy.setQuery).toHaveBeenLastCalledWith({ facets: ['one-shot'] })
  })

  it('shows a sample’s role, sets it, and offers the one its name suggests', async () => {
    const kick = sample('a', 'Kick')
    const snare = { ...sample('b', 'Snare'), role: 'snare' as const }
    const spy = renderPanel([kick, snare])
    const user = userEvent.setup()
    const picker = screen.getByRole('combobox', { name: 'Role of Kick' }) as HTMLSelectElement
    expect(picker.value).toBe('')
    await user.click(
      screen.getByRole('button', { name: 'Use Kick for Kick, the role its name suggests' }),
    )
    expect(spy.setRole).toHaveBeenLastCalledWith(['a'], 'kick')
    await user.selectOptions(picker, 'tom')
    expect(spy.setRole).toHaveBeenLastCalledWith(['a'], 'tom')

    await user.click(screen.getByRole('radio', { name: /^Snare/ }))
    expect(screen.getByRole('radio', { name: /^Snare/ }).closest('label')?.textContent).toContain(
      'Snare · ',
    )
    const snarePicker = screen.getByRole('combobox', { name: 'Role of Snare' }) as HTMLSelectElement
    expect(snarePicker.value).toBe('snare')
    expect(screen.queryByRole('button', { name: /the role its name suggests/ })).toBeNull()
    await user.selectOptions(snarePicker, '')
    expect(spy.setRole).toHaveBeenLastCalledWith(['b'], null)
  })

  it('gives ticked samples a role from the bar, and all samples their suggested roles', async () => {
    const spy = renderPanel(samples)
    const user = userEvent.setup()
    await user.click(screen.getByRole('checkbox', { name: 'Tick Kick' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tick Hat' }))
    await user.click(screen.getByRole('button', { name: 'Role for the 2 ticked samples' }))
    const menu = screen.getByRole('menu', { name: 'Role for the 2 ticked samples' })
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .slice(0, 3)
        .map((item) => item.textContent),
    ).toEqual(['Use the suggested roles', 'No role', 'Kick'])
    await user.click(within(menu).getByRole('menuitem', { name: 'Closed hat' }))
    expect(spy.setRole).toHaveBeenLastCalledWith(['a', 'c'], 'closed-hat')
    await screen.findByText('Gave 0 samples the role Closed hat.')

    await user.click(screen.getByRole('button', { name: 'Role for the 2 ticked samples' }))
    await user.click(screen.getByRole('menuitem', { name: 'Use the suggested roles' }))
    expect(spy.acceptSuggestedRoles).toHaveBeenLastCalledWith(['a', 'c'])

    await user.click(screen.getByRole('button', { name: 'Library actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Give samples their suggested roles' }))
    expect(spy.acceptSuggestedRoles).toHaveBeenLastCalledWith()
    await screen.findByText('No sample without a role has one its name suggests.')
  })
})

describe('SamplesView More like this', () => {
  afterEach(cleanup)

  /** Adds generated drums to a device's Library, each at `gain`. */
  async function drums(device: FakeDevice, voices: [string, DrumVoice | 'loop', number?][]) {
    const added: LibrarySample[] = []
    for (const [name, voice, gain = 1] of voices) {
      const audio =
        voice === 'loop'
          ? new Float32Array(48_000 * 3).fill(0.25)
          : drum(voice).map((value) => value * gain)
      const bytes = audioWav([audio])
      const header = readWavInfo(bytes)
      if (header.status !== 'ok') throw new Error('fixture unreadable')
      added.push(
        await device.library.add({
          name,
          fileName: `${name}.wav`,
          original: bytes,
          originalInfo: header.info,
          md7: bytes,
          md7Info: header.info,
        }),
      )
    }
    return added
  }

  it('orders the one-shots by how alike they sound, and goes back to name order', async () => {
    const device = fakeDevice()
    const list = await drums(device, [
      ['A hat', 'closedHat'],
      ['B kick', 'kick'],
      ['C loop', 'loop'],
      // Quieter, so not the same audio, which the Library would keep once.
      ['D kick', 'kick', 0.5],
      ['E open hat', 'openHat'],
    ])
    renderPanel(list, null, [], {}, device)
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: /^B kick/ }))
    // From the keyboard: Enter opens the menu, and More like this is its first item.
    screen.getByRole('button', { name: 'B kick actions' }).focus()
    await user.keyboard('{Enter}')
    const item = screen.getAllByRole('menuitem')[0]
    expect(item.textContent).toBe('More like this')
    item.focus()
    await user.keyboard('{Enter}')

    // The kick first, then the other kick, then the hats; the loop isn't compared.
    const status = await screen.findByText('Sounds like B kick: 4 one-shots, closest first.')
    expect(status.getAttribute('role')).toBe('status')
    const names = () =>
      screen
        .getAllByRole('checkbox', { name: /^Tick / })
        .map((box) => box.getAttribute('aria-label'))
        .filter((name) => name !== 'Tick all shown')
    // The list follows the message, as it is drawn at a lower priority.
    await waitFor(() =>
      expect(names()).toEqual([
        'Tick B kick',
        'Tick D kick',
        expect.stringMatching(/hat$/),
        expect.stringMatching(/hat$/),
      ]),
    )

    screen.getByRole('button', { name: 'Back to name order' }).focus()
    await user.keyboard('{Enter}')
    expect(screen.queryByText(/Sounds like/)).toBeNull()
    await waitFor(() => expect(names()).toHaveLength(5))
  })

  it('says why a loop can’t be compared', async () => {
    const device = fakeDevice()
    const list = await drums(device, [['Loop', 'loop']])
    renderPanel(list, null, [], {}, device)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Loop actions' }))
    const item = screen.getByRole('menuitem', { name: 'More like this' })
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(item.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Only one-shots are compared by sound.',
    )
  })
})
