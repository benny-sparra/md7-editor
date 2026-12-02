import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CardController } from '@/hooks/use-card'
import type { SlotsActions } from '@/hooks/use-slots'
import type { AuditionController } from './types'
import type { LibrarySample } from '@/lib/workspace/types'
import { SlotPicker } from './slot-picker'

const card = {
  state: {
    store: {},
    entries: [
      { kind: 'file', path: 'kits/808/KICK.wav' },
      { kind: 'file', path: 'kits/808/SNARE.wav' },
      { kind: 'file', path: '.Trashes/old.wav' },
      { kind: 'file', path: 'notes.txt' },
    ],
  },
} as unknown as CardController

const samples = [
  { id: 'a', name: 'Heart of glass', md7: { info: { frames: 48000, sampleRate: 48000 } } },
] as unknown as LibrarySample[]

function renderPicker() {
  const actions = {
    assign: vi.fn(async () => true),
    assignSample: vi.fn(async () => true),
  }
  const onDone = vi.fn()
  const audition = {
    state: { playing: null },
    actions: {
      stop: vi.fn(),
      playFile: vi.fn(async () => true),
      playSample: vi.fn(async () => true),
    },
  }
  render(
    <SlotPicker
      card={card}
      slot={267}
      replacing={false}
      samples={samples}
      actions={actions as unknown as SlotsActions}
      audition={audition as unknown as AuditionController}
      onDone={onDone}
    />,
  )
  return { actions, audition, onDone }
}

describe('SlotPicker', () => {
  afterEach(cleanup)

  it('is a modal with the filter focused and Assign disabled until something is picked', () => {
    renderPicker()
    screen.getByRole('dialog', { name: 'Assign a file to slot 267' })
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter by name' }))
    const assign = screen.getByRole('button', { name: 'Assign' })
    expect(assign).toHaveProperty('disabled', true)
    expect(assign.getAttribute('aria-describedby')).toBeTruthy()
    expect(
      screen.getAllByRole('radio').map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['Heart of glass1.00 s', 'kits/808/KICK.wav', 'kits/808/SNARE.wav'])
  })

  it('picks with the arrow keys across both lists and assigns from the footer', async () => {
    const user = userEvent.setup()
    const { actions, onDone } = renderPicker()

    // The filter has focus; Tab passes the first row's play button to reach the list.
    await user.tab()
    await user.tab()
    await user.keyboard(' ')
    expect(screen.getByRole('radio', { name: /Heart of glass/ })).toHaveProperty('checked', true)
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('radio', { name: 'kits/808/KICK.wav' })).toHaveProperty('checked', true)

    await user.click(screen.getByRole('button', { name: 'Assign' }))
    expect(actions.assign).toHaveBeenCalledWith(267, 'kits/808/KICK.wav')
    expect(onDone).toHaveBeenCalled()
  })

  it('assigns a library sample on a double-click or Enter', async () => {
    const user = userEvent.setup()
    const { actions } = renderPicker()

    await user.dblClick(screen.getByText('Heart of glass'))
    expect(actions.assignSample).toHaveBeenCalledWith(267, 'a')

    cleanup()
    const second = renderPicker()
    await user.click(screen.getByText('kits/808/SNARE.wav'))
    await user.keyboard('{Enter}')
    expect(second.actions.assign).toHaveBeenCalledWith(267, 'kits/808/SNARE.wav')
  })

  it('waits for a visible pick when the filter hides the chosen one', async () => {
    const user = userEvent.setup()
    renderPicker()
    await user.click(screen.getByText('kits/808/KICK.wav'))
    expect(screen.getByRole('button', { name: 'Assign' })).toHaveProperty('disabled', false)
    await user.type(screen.getByRole('searchbox'), 'snare')
    expect(screen.getByRole('button', { name: 'Assign' })).toHaveProperty('disabled', true)
  })

  it('closes from the X in the title bar and has no Cancel in the footer', async () => {
    const user = userEvent.setup()
    const { onDone } = renderPicker()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onDone).toHaveBeenCalled()
  })

  it('auditions a library sample and a card file from their play buttons', async () => {
    const user = userEvent.setup()
    const { audition } = renderPicker()
    await user.click(screen.getByRole('button', { name: 'Play Heart of glass' }))
    expect(audition.actions.playSample).toHaveBeenCalledWith('a')
    await user.click(screen.getByRole('button', { name: 'Play kits/808/KICK.wav' }))
    expect(audition.actions.playFile).toHaveBeenCalledWith(card.state.store, 'kits/808/KICK.wav')
  })
})
