import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { typicalCard } from '@/test/fixtures/cards'

async function openEditAudio(slot = 258) {
  const device: FakeDevice = fakeDevice({ card: new MemoryCardStore(typicalCard().files) })
  window.history.replaceState(null, '', '/samples')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: `Slot ${slot} actions` }))
  await user.click(screen.getByRole('menuitem', { name: 'Trim and tune…' }))
  await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
  const editor = await screen.findByRole('group', { name: 'Edit audio' })
  return { device, user, editor }
}

const tool = (name: string) =>
  within(screen.getByRole('toolbar', { name: 'Edit tools' })).getByRole('button', { name })

const description = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ')

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('SampleEditor', () => {
  it('keeps range tools disabled, saying why, until there is a selection', async () => {
    await openEditAudio()
    expect(screen.getByText('Nothing selected: edits apply to the whole file.')).toBeTruthy()
    const crop = tool('Crop')
    expect(crop.getAttribute('aria-disabled')).toBe('true')
    expect(description(crop)).toBe('Select part of the audio first.')
    expect(description(tool('Mix to mono'))).toBe('The audio is already mono.')
    expect(description(tool('Undo'))).toBe('Nothing to undo.')
    expect(tool('Reverse').getAttribute('aria-disabled')).toBeNull()
  })

  it('moves through the toolbar with the arrow keys, Home and End, as one tab stop', async () => {
    const { user } = await openEditAudio()
    const toolbar = screen.getByRole('toolbar', { name: 'Edit tools' })
    const buttons = within(toolbar).getAllByRole('button')
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1)
    buttons[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tool('Delete'))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(tool('Redo'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tool('Crop'))
    await user.keyboard('{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(tool('Redo'))
  })

  it('selects all, moves the edges from the keyboard, and crops', async () => {
    const { user, editor } = await openEditAudio()
    await user.click(screen.getByRole('button', { name: 'Select all' }))
    const start = screen.getByRole('slider', { name: 'Selection start' })
    const end = screen.getByRole('slider', { name: 'Selection end' })
    const frames = Number(end.getAttribute('aria-valuenow'))
    start.focus()
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}')
    const moved = Number(start.getAttribute('aria-valuenow'))
    expect(moved).toBeGreaterThan(0)
    end.focus()
    await user.keyboard('{PageDown}')
    expect(Number(end.getAttribute('aria-valuenow'))).toBeLessThan(frames)

    await user.click(tool('Crop'))
    expect(within(editor).getByRole('status').textContent).toMatch(/^Cropped to /)
    expect(within(editor).getByRole('listitem').textContent).toMatch(/^Cropped to /)
    expect(screen.getByText('Nothing selected: edits apply to the whole file.')).toBeTruthy()
  })

  it('applies gain from its form, then undoes and redoes with the keyboard', async () => {
    const { user, editor } = await openEditAudio()
    await user.click(tool('Gain…'))
    const form = screen.getByRole('dialog', { name: 'Gain' })
    const field = within(form).getByRole('spinbutton', { name: 'Gain (dB)' })
    await user.clear(field)
    await user.type(field, '-6')
    await user.click(within(form).getByRole('button', { name: 'Apply' }))
    expect(within(editor).getByRole('listitem').textContent).toBe(
      'Changed the gain of the whole file by -6.0 dB',
    )

    tool('Reverse').focus()
    await user.keyboard('{Control>}z{/Control}')
    expect(within(editor).queryByRole('listitem')).toBeNull()
    expect(within(editor).getByText(/^Undone: Changed the gain/)).toBeTruthy()
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    expect(within(editor).getAllByRole('listitem')).toHaveLength(1)
  })

  it('keeps a normalise level above 0 dBFS out of the edits', async () => {
    const { user, editor } = await openEditAudio()
    await user.click(tool('Normalise…'))
    const form = screen.getByRole('dialog', { name: 'Normalise' })
    const field = within(form).getByRole('spinbutton', { name: /Peak level/ })
    await user.clear(field)
    await user.type(field, '3')
    await user.click(within(form).getByRole('button', { name: 'Apply' }))
    expect((field as HTMLInputElement).validity.rangeOverflow).toBe(true)
    expect(within(editor).queryByRole('listitem')).toBeNull()
  })

  it('saves the edit as a new file and points the slot at it', async () => {
    const { user, device } = await openEditAudio()
    const save = screen.getByRole('button', { name: 'Save as new file' })
    expect(description(save)).toBe('Make an edit first.')
    await user.click(tool('Reverse'))
    await user.click(save)
    await waitFor(() =>
      expect(screen.getByText(/^Saved as kits\/808\/KICK-edit\.wav\./)).toBeTruthy(),
    )
    expect(screen.getAllByText('kits/808/KICK-edit.wav').length).toBeGreaterThan(0)
    const [sample] = await device.library.list()
    expect(sample.derivedFrom).toEqual({ name: 'KICK', edits: [{ kind: 'reverse' }] })
    // The editor reopens on the new file with its edit saved.
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: 'Edit audio' })).getByRole('listitem').textContent,
      ).toMatch(/\(saved\)$/),
    )
  })

  it('asks before closing with unsaved edits', async () => {
    const { user } = await openEditAudio()
    await user.click(tool('Reverse'))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    const dialog = screen.getByRole('dialog', { name: 'Discard unsaved edits?' })
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('group', { name: 'Edit audio' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(
      within(screen.getByRole('dialog', { name: 'Discard unsaved edits?' })).getByRole('button', {
        name: 'Discard and close',
      }),
    )
    expect(screen.queryByRole('group', { name: 'Edit audio' })).toBeNull()
  })

  it('remembers the zero-crossing snap', async () => {
    const { user } = await openEditAudio()
    const snap = screen.getByRole('checkbox', { name: 'Snap to zero crossings' })
    expect((snap as HTMLInputElement).checked).toBe(false)
    await user.click(snap)
    expect(localStorage.getItem('md7.sampleEdit.snap')).toBe('true')
  })
})
