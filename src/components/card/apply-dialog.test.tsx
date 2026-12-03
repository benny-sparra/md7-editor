import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SetPlan } from '@/hooks/use-card'
import { ApplyDialog } from './apply-dialog'

const plan = (overrides: Partial<SetPlan> = {}): SetPlan => ({
  setId: 'set-a',
  cardLabel: 'SD',
  writes: [
    { path: 'samples/KICK.wav', sampleId: 'kick', bytes: 96_044, reason: 'missing' },
    { path: 'samples/SNARE.wav', sampleId: 'snare', bytes: 48_044, reason: 'different' },
  ],
  unchanged: [],
  removable: ['samples/OLD.wav'],
  unresolved: [],
  manifest: 'changed',
  manifestText: '{}',
  manifestHash: 'hash',
  totalBytes: 144_588,
  drift: 'none',
  issues: [],
  filledHashes: {},
  ...overrides,
})

function renderDialog(props: Partial<Parameters<typeof ApplyDialog>[0]> = {}) {
  const onApply = vi.fn()
  const onCancel = vi.fn()
  render(
    <ApplyDialog
      plan={plan()}
      setName="Drums"
      cardLabel="SD"
      applying={false}
      progress={null}
      onApply={onApply}
      onCancel={onCancel}
      {...props}
    />,
  )
  return { dialog: screen.getByRole('dialog', { name: 'Apply Drums to SD' }), onApply, onCancel }
}

afterEach(cleanup)

describe('ApplyDialog', () => {
  it('lists the files to write, the manifest and the total before anything is written', () => {
    const { dialog } = renderDialog()
    const writes = within(dialog).getByRole('region', { name: 'Files to write' })
    expect(
      within(writes)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['samples/KICK.wavnew, 94 KB', 'samples/SNARE.wavchanged, 47 KB'])
    expect(within(dialog).getByText('The manifest on the card is rewritten.')).toBeTruthy()
    expect(within(dialog).getByText(/^Total to write: /)).toBeTruthy()
  })

  it('starts on the close button and cancels from it', async () => {
    const { dialog, onCancel, onApply } = renderDialog()
    const close = within(dialog).getByRole('button', { name: 'Close' })
    expect(document.activeElement).toBe(close)
    await userEvent.setup().click(close)
    expect(onCancel).toHaveBeenCalled()
    expect(onApply).not.toHaveBeenCalled()
  })

  it('removes unused files only when the box is ticked', async () => {
    const { dialog, onApply } = renderDialog()
    const user = userEvent.setup()
    const box = within(dialog).getByRole('checkbox', { name: 'Remove files no longer used' })
    expect(box.getAttribute('aria-describedby')).toBeTruthy()
    expect(within(dialog).getByText('samples/OLD.wav')).toBeTruthy()
    // Tab from the close button reaches the box, then Cancel and Apply.
    await user.tab()
    expect(document.activeElement).toBe(box)
    await user.keyboard(' ')
    await user.tab()
    await user.tab()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Apply' }))
    await user.keyboard('{Enter}')
    expect(onApply).toHaveBeenCalledWith({ removeUnused: true })
  })

  it('warns when the card changed since the last apply', () => {
    const { dialog } = renderDialog({ plan: plan({ drift: 'card-changed' }) })
    expect(
      within(dialog).getByText(/This card has changed since the set was last applied/),
    ).toBeTruthy()
  })

  it('refuses to apply a set with files the Library doesn’t have, and says why', () => {
    const { dialog } = renderDialog({ plan: plan({ unresolved: ['samples/GONE.wav'] }) })
    const apply = within(dialog).getByRole('button', { name: 'Apply' })
    expect(apply.hasAttribute('disabled')).toBe(true)
    const why = document.getElementById(apply.getAttribute('aria-describedby') ?? '')
    expect(why?.textContent).toMatch(/have no Library sample behind them/)
    expect(within(dialog).getByText('samples/GONE.wav')).toBeTruthy()
  })

  it('shows progress as a status while writing, with every control held', () => {
    const { dialog } = renderDialog({
      applying: true,
      progress: { done: 96_044, total: 144_588, path: 'samples/KICK.wav' },
    })
    expect(within(dialog).getByRole('status').textContent).toMatch(
      /^Written 94 KB of 142 KB: samples\/KICK\.wav$/,
    )
    for (const name of ['Close', 'Cancel', 'Apply']) {
      expect(within(dialog).getByRole('button', { name }).hasAttribute('disabled')).toBe(true)
    }
  })
})
