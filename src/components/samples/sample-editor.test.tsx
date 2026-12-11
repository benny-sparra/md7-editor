import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { typicalCard } from '@/test/fixtures/cards'

async function openEditAudio(slot = 258) {
  const device: FakeDevice = fakeDevice({
    seedSet: true,
    card: new MemoryCardStore(typicalCard().files),
  })
  window.history.replaceState(null, '', '/samples')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: `Slot ${slot} actions` }))
  await user.click(screen.getByRole('menuitem', { name: 'Edit…' }))
  await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
  const editor = await screen.findByRole('group', { name: 'Edit audio' })
  return { device, user, editor }
}

const tool = (name: string) =>
  within(screen.getByRole('toolbar', { name: 'Edit tools' })).getByRole('button', { name })

async function effect(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(tool('Effects'))
  await user.click(screen.getByRole('menuitem', { name }))
}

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
    expect(screen.queryByRole('button', { name: 'Clear selection' })).toBeNull()
    const crop = tool('Crop to selection')
    expect(crop.getAttribute('aria-disabled')).toBe('true')
    expect(description(crop)).toBe('Select part of the audio first.')
    expect(description(tool('Undo'))).toBe('Nothing to undo.')
    expect(description(tool('Zoom out'))).toBe('Zoomed all the way out.')
    const mono = screen.getByRole('menuitem', { name: 'Mix to mono', hidden: true })
    expect(description(mono)).toBe('The audio is already mono.')
    expect(
      screen.getByRole('menuitem', { name: 'Reverse', hidden: true }).getAttribute('aria-disabled'),
    ).toBeNull()
  })

  it('moves through the toolbar with the arrow keys, Home and End, as one tab stop', async () => {
    const { user } = await openEditAudio()
    const toolbar = screen.getByRole('toolbar', { name: 'Edit tools' })
    const buttons = within(toolbar).getAllByRole('button')
    expect(buttons.filter((button) => button.tabIndex === 0)).toHaveLength(1)
    buttons[0].focus()
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tool('Undo'))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(tool('Snap to zero crossings'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(tool('Play edit'))
    await user.keyboard('{Home}{ArrowLeft}')
    expect(document.activeElement).toBe(tool('Snap to zero crossings'))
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

    expect(within(editor).getByText(/^\d+–\d+ ms · \d+ ms$/)).toBeTruthy()

    await user.click(tool('Crop to selection'))
    expect(within(editor).getByRole('status').textContent).toMatch(/^Cropped to /)
    const history = within(editor).getByRole('button', { name: 'History (1)' })
    expect(history.getAttribute('aria-expanded')).toBe('false')
    await user.click(history)
    expect(history.getAttribute('aria-expanded')).toBe('true')
    expect(within(editor).getByRole('listitem', { hidden: true }).textContent).toMatch(
      /^Cropped to /,
    )
    expect(screen.queryByRole('button', { name: 'Clear selection' })).toBeNull()
  })

  it('applies gain from its form, then undoes and redoes with the keyboard', async () => {
    const { user, editor } = await openEditAudio()
    await effect(user, 'Gain…')
    const form = screen.getByRole('dialog', { name: 'Gain' })
    const field = within(form).getByRole('spinbutton', { name: 'Gain (dB)' })
    await user.clear(field)
    await user.type(field, '-6')
    await user.click(within(form).getByRole('button', { name: 'Apply' }))
    expect(within(editor).getByRole('listitem', { hidden: true }).textContent).toBe(
      'Changed the gain of the whole file by -6.0 dB',
    )
    expect(screen.queryByRole('dialog', { name: 'Gain' })).toBeNull()
    expect(document.activeElement).toBe(tool('Effects'))

    await user.keyboard('{Control>}z{/Control}')
    expect(within(editor).queryByRole('listitem', { hidden: true })).toBeNull()
    expect(within(editor).getByText(/^Undone: Changed the gain/)).toBeTruthy()
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    expect(within(editor).getAllByRole('listitem', { hidden: true })).toHaveLength(1)
  })

  it('opens an effect on its field, and Close returns to Effects with no Cancel', async () => {
    const { user } = await openEditAudio()
    await effect(user, 'Gain…')
    const form = screen.getByRole('dialog', { name: 'Gain' })
    expect(document.activeElement).toBe(within(form).getByRole('spinbutton', { name: 'Gain (dB)' }))
    expect(within(form).queryByRole('button', { name: 'Cancel' })).toBeNull()
    await user.click(within(form).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Gain' })).toBeNull()
    expect(document.activeElement).toBe(tool('Effects'))
  })

  it('keeps a normalise level above 0 dBFS out of the edits', async () => {
    const { user, editor } = await openEditAudio()
    await effect(user, 'Normalise…')
    const form = screen.getByRole('dialog', { name: 'Normalise' })
    const field = within(form).getByRole('spinbutton', { name: /Peak level/ })
    await user.clear(field)
    await user.type(field, '3')
    await user.click(within(form).getByRole('button', { name: 'Apply' }))
    expect((field as HTMLInputElement).validity.rangeOverflow).toBe(true)
    expect(within(editor).queryByRole('listitem', { hidden: true })).toBeNull()
  })

  it('fades out the whole file from the Effects menu, moving through it with the arrow keys', async () => {
    const { user, editor } = await openEditAudio()
    await user.click(tool('Effects'))
    const menu = screen.getByRole('menu', { name: 'Effects' })
    within(menu).getByRole('menuitem', { name: 'Fade in' }).focus()
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Fade out' }))
    await user.keyboard('{End}')
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Mix to mono' }))
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Fade in' }))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(within(editor).getByRole('listitem', { hidden: true }).textContent).toMatch(
      /^Faded out 0 to \d+ ms$/,
    )
  })

  it('shows a playhead while the edit plays', async () => {
    const { user, device } = await openEditAudio()
    await user.click(tool('Play edit'))
    await waitFor(() => expect(tool('Stop')).toBeTruthy())
    const line = document.querySelector<HTMLElement>('[data-playhead]')!
    await waitFor(() => expect(line.hidden).toBe(false))
    expect(line.style.left).toBe('0%')
    act(() => device.audio[0].sources[0].end())
    expect(document.querySelector('[data-playhead]')).toBeNull()
  })

  it('tags the slot’s Library sample from the Tags tab, and the Library catches up', async () => {
    const { user, device } = await openEditAudio()
    const area = screen.getByRole('region', { name: 'Edit KICK.wav' })
    // The tabs are one tab stop: the arrow keys reach Tags.
    expect(document.activeElement).toBe(within(area).getByRole('tab', { name: 'Edit audio' }))
    await user.keyboard('{ArrowRight}')
    const panel = within(area).getByRole('tabpanel', { name: 'Tags' })
    expect(within(panel).queryByRole('list', { name: 'Tags on KICK.wav' })).toBeNull()
    // With no tags, a note says what they are for, until the first one is added.
    await within(panel).findByText(/^Add tags like kick or 808/)
    const field = await within(panel).findByRole('combobox', { name: 'New tag' })
    await user.type(field, 'boom{Enter}')
    await within(panel).findByText('Tagged 1 sample boom.')
    expect((field as HTMLInputElement).value).toBe('')
    expect(within(panel).queryByText(/^Add tags like kick or 808/)).toBeNull()
    // No list of every tag: the sample's own are the chips.
    expect(within(panel).queryByRole('checkbox')).toBeNull()
    const chips = await within(panel).findByRole('list', { name: 'Tags on KICK.wav' })
    expect(chips.textContent).toBe('boom')
    // The title is for screen readers only, so the tabs line up on the left.
    expect(within(area).getByRole('heading', { name: 'Edit KICK.wav' }).className).toContain(
      'sr-only',
    )
    const kick = (await device.library.list()).find((sample) => sample.name === 'KICK')
    expect(kick?.tags).toEqual(['boom'])

    await user.click(screen.getByRole('tab', { name: /^Library/ }))
    await screen.findByRole('button', { name: /^boom, 1 sample/ })
  })

  it('takes a tag off the slot’s sample from its chip in the Tags tab', async () => {
    const { user, device } = await openEditAudio()
    const kick = (await device.library.list()).find((sample) => sample.name === 'KICK')!
    await device.library.update(kick.id, { tags: ['boom', 'a very long tag name for a kick drum'] })
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: 'Slot 258 actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Edit…' }))
    const area = screen.getByRole('region', { name: 'Edit KICK.wav' })
    await user.click(within(area).getByRole('tab', { name: 'Tags' }))
    const chips = await within(area).findByRole('list', { name: 'Tags on KICK.wav' })
    const long = within(chips).getByText('a very long tag name for a kick drum')
    expect([long.className.includes('truncate'), long.title]).toEqual([
      true,
      'a very long tag name for a kick drum',
    ])
    await user.click(within(chips).getByRole('button', { name: 'Take boom off KICK.wav' }))
    await waitFor(async () =>
      expect((await device.library.get(kick.id))?.tags).toEqual([
        'a very long tag name for a kick drum',
      ]),
    )
    // Focus moves to the tag that took its place.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(area).getByRole('button', {
          name: 'Take a very long tag name for a kick drum off KICK.wav',
        }),
      ),
    )
  })

  it('plays the trim from the trim tab’s tool row, with a playhead', async () => {
    const { user, device } = await openEditAudio()
    await user.click(screen.getByRole('tab', { name: 'Trim and tune' }))
    const panel = screen.getByRole('tabpanel', { name: 'Trim and tune' })
    await user.click(within(panel).getByRole('button', { name: 'Play trimmed' }))
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Stop' })).toBeTruthy())
    await waitFor(() =>
      expect(panel.querySelector<HTMLElement>('[data-playhead]')?.hidden).toBe(false),
    )
    act(() => device.audio[0].sources[0].end())
    expect(panel.querySelector('[data-playhead]')).toBeNull()
  })

  it('updates the trim fields as a marker is dragged, before it is let go', async () => {
    await openEditAudio()
    fireEvent.click(screen.getByRole('tab', { name: 'Trim and tune' }))
    const panel = screen.getByRole('tabpanel', { name: 'Trim and tune' })
    const start = within(panel).getByRole('slider', { name: 'Trim start' })
    const field = within(panel).getByRole('spinbutton', { name: 'Start (ms)' }) as HTMLInputElement
    vi.spyOn(start.parentElement!, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, width: 100, height: 10 }),
    )
    const frames = Number(
      within(panel).getByRole('slider', { name: 'Trim end' }).getAttribute('aria-valuemax'),
    )
    fireEvent.pointerDown(start, { clientX: 10, pointerId: 1 })
    fireEvent.pointerMove(start, { clientX: 20, pointerId: 1 })
    // The kick is 48 kHz, so 48 frames to the millisecond.
    expect(Number(field.value)).toBeCloseTo(frames / 5 / 48, 0)
    fireEvent.pointerUp(start, { pointerId: 1 })
    expect(Number(field.value)).toBeCloseTo(frames / 5 / 48, 0)

    // Typing a time sets the trim in frames.
    const end = within(panel).getByRole('spinbutton', { name: 'End (ms)' })
    fireEvent.change(end, { target: { value: '200' } })
    expect(
      within(panel).getByRole('slider', { name: 'Trim end' }).getAttribute('aria-valuenow'),
    ).toBe('9600')
  })

  it('asks before clearing a slot, and keeps it on cancel', async () => {
    const { user } = await openEditAudio()
    await user.click(screen.getByRole('button', { name: 'Slot 259 actions' }))
    const menu = screen.getByRole('menu', { name: 'Slot 259 actions' })
    const items = within(menu).getAllByRole('menuitem')
    expect(items.map((item) => item.textContent)).toEqual([
      'Edit…',
      'Add to favourites',
      'Tags…',
      'Replace file…',
      'Clear slot',
    ])
    expect(items.at(-1)!.className).toContain('text-error')
    await user.click(items.at(-1)!)
    const confirm = screen.getByRole('dialog', { name: 'Clear slot 259?' })
    expect(within(confirm).getByText(/no longer play SNARE\.wav/)).toBeTruthy()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('dialog', { name: 'Clear slot 259?' })).toBeNull()
    expect(screen.getByRole('button', { name: 'SNARE.wav: edit slot 259' })).toBeTruthy()
  })

  it('plays and stops with Space, but leaves Space to a focused button', async () => {
    const { user, device } = await openEditAudio()
    await user.click(screen.getByRole('tab', { name: 'Trim and tune' }))
    const panel = screen.getByRole('tabpanel', { name: 'Trim and tune' })
    ;(document.activeElement as HTMLElement).blur()
    await user.keyboard(' ')
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Stop' })).toBeTruthy())
    await user.keyboard(' ')
    expect(within(panel).getByRole('button', { name: 'Play trimmed' })).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
    ;(document.activeElement as HTMLElement).blur()
    await user.keyboard(' ')
    await waitFor(() => expect(tool('Stop')).toBeTruthy())
    expect(device.audio[0].sources.length).toBeGreaterThan(1)

    // Space on a focused button presses that button, once.
    tool('Undo').focus()
    const before = device.audio[0].sources.length
    await user.keyboard(' ')
    expect(device.audio[0].sources.length).toBe(before)
  })

  it('loops playback from the Loop box, following tuning and edits while it plays', async () => {
    const { user, device } = await openEditAudio()
    await user.click(screen.getByRole('tab', { name: 'Trim and tune' }))
    const panel = screen.getByRole('tabpanel', { name: 'Trim and tune' })
    const box = within(panel).getByRole('checkbox', { name: 'Loop' })
    await user.click(box)
    expect(localStorage.getItem('md7.slotEditor.loop')).toBe('true')
    await user.click(within(panel).getByRole('button', { name: 'Play trimmed' }))
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Stop' })).toBeTruthy())
    const [source] = device.audio[0].sources
    expect(source.loop).toBe(true)

    // Turning the semitones knob retunes the playing loop without restarting it.
    // jsdom doesn't move a range input from the keyboard, so set it as the browser would.
    fireEvent.change(within(panel).getByRole('slider', { name: 'Semitones' }), {
      target: { value: '1' },
    })
    expect(source.playbackRate.value).toBeGreaterThan(1)
    expect(device.audio[0].sources).toHaveLength(1)

    // On the Edit audio tab the same box is ticked, and an edit restarts the loop on the result.
    await user.click(screen.getByRole('tab', { name: 'Edit audio' }))
    expect(
      screen
        .getAllByRole('checkbox', { name: 'Loop' })
        .every((item) => (item as HTMLInputElement).checked),
    ).toBe(true)
    await user.click(tool('Play edit'))
    await waitFor(() => expect(tool('Stop')).toBeTruthy())
    const before = device.audio[0].sources.length
    await effect(user, 'Reverse')
    await waitFor(() => expect(device.audio[0].sources.length).toBe(before + 1))
    expect(device.audio[0].sources.at(-1)!.loop).toBe(true)
  })

  it('selects all with Ctrl or Command + A and clears with Escape, as Audacity does', async () => {
    const { user, editor } = await openEditAudio()
    expect(within(editor).queryByRole('button', { name: 'Clear selection' })).toBeNull()
    tool('Play edit').focus()
    await user.keyboard('{Control>}a{/Control}')
    expect(within(editor).getByText(/^0–\d+ ms · \d+ ms$/)).toBeTruthy()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('button', { name: 'Clear selection' })).toBeNull()
    await user.keyboard('{Meta>}a{/Meta}')
    const clear = within(editor).getByRole('button', { name: 'Clear selection' })
    expect(clear.textContent).toBe('Clear')
    await user.click(clear)
    expect(within(editor).getByRole('button', { name: 'Select all' })).toBeTruthy()
  })

  it('saves the edit as a new file and points the slot at it', async () => {
    const { user, device } = await openEditAudio()
    const save = screen.getByRole('button', { name: 'Save' })
    expect(description(save)).toBe('Make an edit first.')
    await effect(user, 'Reverse')
    await user.click(save)
    await waitFor(() =>
      expect(screen.getByText(/^Saved as kits\/808\/KICK-edit\.wav\./)).toBeTruthy(),
    )
    expect(screen.getAllByText('kits/808/KICK-edit.wav').length).toBeGreaterThan(0)
    // The Library also holds the card's samples, imported with its Set.
    const sample = (await device.library.list()).find((item) => item.derivedFrom)
    expect(sample?.derivedFrom).toEqual({ name: 'KICK', edits: [{ kind: 'reverse' }] })
    // The editor reopens on the new file with its edit saved.
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: 'Edit audio' })).getByRole('listitem', {
          hidden: true,
        }).textContent,
      ).toMatch(/\(saved\)$/),
    )
  })

  it('asks before closing with unsaved edits', async () => {
    const { user } = await openEditAudio()
    await effect(user, 'Reverse')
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

  it('closes from the slot’s name too, asking first about unsaved edits', async () => {
    const { user } = await openEditAudio()
    const name = screen.getByRole('button', { name: 'KICK.wav: edit slot 258' })
    expect(name.getAttribute('aria-expanded')).toBe('true')
    await effect(user, 'Reverse')
    await user.click(name)
    const dialog = screen.getByRole('dialog', { name: 'Discard unsaved edits?' })
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('group', { name: 'Edit audio' })).toBeTruthy()
    await user.click(name)
    await user.click(
      within(screen.getByRole('dialog', { name: 'Discard unsaved edits?' })).getByRole('button', {
        name: 'Discard and close',
      }),
    )
    expect(screen.queryByRole('group', { name: 'Edit audio' })).toBeNull()
    expect(name.getAttribute('aria-expanded')).toBe('false')
    // With nothing unsaved, the name opens and closes it at once.
    await user.click(name)
    expect(name.getAttribute('aria-expanded')).toBe('true')
    await user.click(name)
    expect(name.getAttribute('aria-expanded')).toBe('false')
  })

  it('remembers the zero-crossing snap', async () => {
    const { user } = await openEditAudio()
    const snap = tool('Snap to zero crossings')
    expect(snap.getAttribute('aria-pressed')).toBe('false')
    await user.click(snap)
    expect(snap.getAttribute('aria-pressed')).toBe('true')
    expect(localStorage.getItem('md7.sampleEdit.snap')).toBe('true')
  })
})
