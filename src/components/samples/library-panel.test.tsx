import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ImportActions, ImportState } from '@/hooks/use-import'
import type { SlotsActions, SlotsState } from '@/hooks/use-slots'
import { fakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import type { LibrarySample } from '@/lib/workspace/types'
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

const state = (list: LibrarySample[]): ImportState => ({
  items: [],
  progress: { finished: 0, total: 0 },
  busy: false,
  samples: list,
  query: {},
  error: null,
})

const actions = (): ImportActions => ({
  add: vi.fn(),
  clearFinished: vi.fn(),
  setQuery: vi.fn(),
  refresh: vi.fn(async () => {}),
  removeSample: vi.fn(async () => true),
})

const audition = {
  state: { playing: null },
  actions: { stop: vi.fn(), playSample: vi.fn(async () => {}) },
} as unknown as AuditionController

const rows = (free: number[]) =>
  free.map((slot) => ({ slot, record: null })) as unknown as SlotsState['rows']

function renderPanel(list: LibrarySample[], slots: SlotsState['rows'] | null = rows([267])) {
  const remove = actions()
  render(
    <DeviceProvider device={fakeDevice()}>
      <LibraryPanel
        state={state(list)}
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

  it('removes the picked sample', async () => {
    const remove = renderPanel(samples)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Remove Kick from the library' }))
    expect(remove.removeSample).toHaveBeenCalledWith('a')
  })

  it('says what an edited sample was made from', () => {
    renderPanel([
      { ...sample('d', 'KICK-edit'), derivedFrom: { name: 'KICK', edits: [{ kind: 'reverse' }] } },
    ])
    expect(screen.getByText('Made from').nextElementSibling?.textContent).toBe('KICK')
  })

  it('asks for a card before offering slots', () => {
    renderPanel(samples, null)
    screen.getByText('Open a card to put samples in slots.')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('explains the empty library', () => {
    renderPanel([])
    screen.getByText(/No samples yet/)
    expect(screen.queryByRole('group', { name: 'Library samples' })).toBeNull()
  })
})
