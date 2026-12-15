import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SetPlan } from '@/hooks/use-card'
import { ApplyDialog } from './apply-dialog'

const plan = (overrides: Partial<SetPlan> = {}): SetPlan => ({
  setId: 'set-a',
  cardLabel: 'SD',
  writes: [
    { path: 'samples/KICK.wav', sampleId: 'kick', bytes: 96_044 },
    { path: 'samples/SNARE.wav', sampleId: 'snare', bytes: 48_044 },
  ],
  unchanged: [],
  removable: ['samples/OLD.wav'],
  dropped: [],
  unresolved: [],
  manifest: 'changed',
  manifestText: '{}',
  manifestHash: 'hash',
  keep: null,
  setFile: null,
  pointer: null,
  removalBlocked: false,
  activate: true,
  optional: false,
  renames: {},
  totalBytes: 144_588,
  drift: 'none',
  issues: [],
  filledHashes: {},
  ...overrides,
})

function renderDialog(props: Partial<Parameters<typeof ApplyDialog>[0]> = {}) {
  const onApply = vi.fn()
  const onCancel = vi.fn()
  const onKeepCard = vi.fn()
  render(
    <ApplyDialog
      plan={plan()}
      setName="Drums"
      cardLabel="SD"
      applying={false}
      progress={null}
      onApply={onApply}
      onCancel={onCancel}
      onKeepCard={onKeepCard}
      {...props}
    />,
  )
  const dialog = screen.getByRole('dialog', { name: 'Apply Drums to SD' })
  return { dialog, onApply, onCancel, onKeepCard }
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
    ).toEqual(['samples/KICK.wav94 KB', 'samples/SNARE.wav47 KB'])
    expect(within(dialog).getByText('The manifest on the card is rewritten.')).toBeTruthy()
    expect(within(dialog).getByText(/^Total to write: /)).toBeTruthy()
  })

  it('warns that the MD-7’s own file list stops at 32 entries in the top folder', () => {
    const { dialog } = renderDialog({
      plan: plan({
        issues: [
          {
            code: 'folder.over-limit',
            severity: 'warning',
            path: '',
            data: { limit: 32, actual: 33 },
          },
        ],
      }),
    })
    expect(
      within(dialog).getByText(
        /top folder has 33 files and folders.*shows only the first 32\. Samples already on pads and slots still play\. A firmware update is planned\./,
      ),
    ).toBeTruthy()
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
    // Tab from the close button reaches the box, then Apply.
    await user.tab()
    expect(document.activeElement).toBe(box)
    await user.keyboard(' ')
    await user.tab()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Apply' }))
    await user.keyboard('{Enter}')
    expect(onApply).toHaveBeenCalledWith({ removeUnused: true })
  })

  it('names the sounds that will stop playing, and offers to import the card instead', async () => {
    const { dialog, onKeepCard, onApply } = renderDialog({
      plan: plan({ dropped: ['samples/OLD.wav', 'samples/MINE.wav'] }),
    })
    expect(
      within(dialog).getByText('2 sounds on this card will no longer play on your MD-7.'),
    ).toBeTruthy()
    expect(within(dialog).getByText('samples/MINE.wav')).toBeTruthy()
    const keep = within(dialog).getByRole('button', { name: 'Import this card as a set instead' })
    keep.focus()
    await userEvent.setup().keyboard('{Enter}')
    expect(onKeepCard).toHaveBeenCalledOnce()
    expect(onApply).not.toHaveBeenCalled()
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
    for (const name of ['Close', 'Apply']) {
      expect(within(dialog).getByRole('button', { name }).hasAttribute('disabled')).toBe(true)
    }
  })
})

describe('ApplyDialog on a card playing another set', () => {
  it('offers to leave that set active, and says what stays', async () => {
    const onActivateChange = vi.fn()
    renderDialog({
      plan: plan({
        optional: true,
        keep: { path: 'SETS/a.json', text: '{}', name: 'Old kit' },
      }),
      onActivateChange,
    })
    screen.getByText('Old kit, which the card plays now, stays on it as a set.')
    const box = screen.getByRole<HTMLInputElement>('checkbox', {
      name: 'Make it the active set on the card',
    })
    expect(box.checked).toBe(true)
    box.focus()
    await userEvent.setup().keyboard(' ')
    expect(onActivateChange).toHaveBeenCalledWith(false)
  })

  describe('over USB', () => {
    const working = {
      applying: true,
      viaDevice: true,
      progress: { done: 1000, total: 4000, path: 'KICK.wav' },
    }

    it('offers to stop, by button and by Escape, and says progress as a status', async () => {
      const onStop = vi.fn()
      const { dialog, onCancel } = renderDialog({ ...working, onStop })
      expect(within(dialog).getByRole('status').textContent).toMatch(/Written .* of .*: KICK\.wav/)
      const user = userEvent.setup()
      const stop = within(dialog).getByRole('button', { name: 'Stop sending' })
      stop.focus()
      await user.keyboard('{Enter}')
      expect(onStop).toHaveBeenCalledTimes(1)
      // jsdom doesn't turn Escape into the browser's `cancel` event.
      fireEvent(dialog, new Event('cancel', { cancelable: true }))
      expect(onStop).toHaveBeenCalledTimes(2)
      expect(onCancel).not.toHaveBeenCalled()
    })

    it('says only changed files go, and leaves removal for a card reader', () => {
      const { dialog } = renderDialog({ viaDevice: true, onStop: vi.fn() })
      expect(within(dialog).getByText(/Only the files that differ are sent/)).toBeTruthy()
      expect(
        within(dialog).queryByRole('checkbox', { name: 'Remove files no longer used' }),
      ).toBeNull()
      expect(within(dialog).getByText(/stay on the card/)).toBeTruthy()
    })

    it('applies without removal, whatever the plan offers', async () => {
      const { dialog, onApply } = renderDialog({ viaDevice: true })
      await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Apply' }))
      expect(onApply).toHaveBeenCalledWith({ removeUnused: false })
    })
  })

  it('has no stop button while writing to a folder, which can’t be stopped half way', () => {
    const { dialog, onCancel } = renderDialog({ applying: true })
    expect(within(dialog).queryByRole('button', { name: 'Stop sending' })).toBeNull()
    const escape = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    expect(onCancel).not.toHaveBeenCalled()
  })
})
