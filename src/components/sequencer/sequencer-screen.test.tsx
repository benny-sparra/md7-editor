import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setTrack } from '@/lib/sequencer/edit'
import { emptySong } from '@/lib/sequencer/song'
import { SequencerScreen } from './sequencer-screen'
import { TrackScreen } from './track-screen'

afterEach(cleanup)

const note = (name: string) => screen.getByRole('button', { name })
const isOn = (name: string) => note(name).getAttribute('aria-pressed') === 'true'
const openTrack = (track: number) =>
  screen.getByRole('button', { name: new RegExp(`^Open track ${track}`) })

async function setNumber(name: string, value: string) {
  const user = userEvent.setup()
  const field = screen.getByRole('spinbutton', { name })
  await user.clear(field)
  await user.type(field, value)
}

describe('SequencerScreen', () => {
  it('opens one track with a row for each key, and keeps the other three in view', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    const grid = screen.getByRole('grid', { name: 'Notes on track 1' })
    expect(within(grid).getAllByRole('row')).toHaveLength(13)
    expect(screen.getAllByRole('button', { name: /^Open track/ })).toHaveLength(3)

    await user.click(openTrack(3))
    expect(screen.getByRole('grid', { name: 'Notes on track 3' })).toBeTruthy()
    expect(document.activeElement).toBe(note('Bar 1, step 1, C4'))
    expect(openTrack(1)).toBeTruthy()
  })

  it('adds and removes a note with one click, on the open track only', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await user.click(note('Bar 1, step 2, E4'))
    expect(isOn('Bar 1, step 2, E4')).toBe(true)
    await user.click(openTrack(2))
    expect(isOn('Bar 1, step 2, E4')).toBe(false)
    await user.click(openTrack(1))
    await user.click(note('Bar 1, step 2, E4'))
    expect(isOn('Bar 1, step 2, E4')).toBe(false)
  })

  it('makes the tracks one tab stop, moved with the arrow keys', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    const stops = within(screen.getByRole('toolbar', { name: 'Tracks' }))
      .getAllByRole('button')
      .filter((button) => button.tabIndex === 0)
    expect(stops).toEqual([note('Bar 1, step 1, C4')])

    stops[0].focus()
    await user.keyboard('{ArrowUp}{End}{ArrowRight}')
    expect(document.activeElement).toBe(note('Bar 1, step 4, C♯4'))
    await user.keyboard('{Home}{ArrowDown}{Enter}')
    expect(isOn('Bar 1, step 1, C4')).toBe(true)

    // Past the notes, the arrows reach the other tracks, and Enter opens one.
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).toBe(openTrack(2))
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(note('Bar 1, step 1, C4'))
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(screen.getByRole('grid', { name: 'Notes on track 3' })).toBeTruthy()
    expect(document.activeElement).toBe(note('Bar 1, step 1, C4'))
  })

  it('plays the keys from the computer keyboard on the chosen step, and says so', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    note('Bar 1, step 1, C4').focus()
    await user.keyboard('{ArrowRight}d')
    expect(isOn('Bar 1, step 2, E4')).toBe(true)
    expect(screen.getByText('E4 added')).toBeTruthy()
    await user.keyboard('d')
    expect(isOn('Bar 1, step 2, E4')).toBe(false)
    expect(screen.getByText('E4 removed')).toBeTruthy()
    // Typing leaves the cursor where it was, so the arrows carry on from the focused note.
    await user.keyboard('{ArrowUp}')
    expect(document.activeElement).toBe(note('Bar 1, step 2, C♯4'))
  })

  it('lights the piano keys on the chosen step, and plays them there', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await user.click(note('Bar 1, step 3, G4'))
    expect(isOn('G4 on the chosen step')).toBe(true)
    await user.click(note('C♯4 on the chosen step'))
    expect(isOn('Bar 1, step 3, C♯4')).toBe(true)
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(note('Bar 1, step 4, G4'))
    expect(isOn('G4 on the chosen step')).toBe(false)
  })

  it('turns the page past its edge, and with its buttons', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await setNumber('Bars', '6')
    expect(screen.getByText('Bars 1–4 of 6')).toBeTruthy()
    await user.click(note('Bar 4, step 4, C4'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(note('Bar 5, step 1, C4'))
    expect(screen.getByText('Bars 5–6 of 6')).toBeTruthy()
    await user.click(note('Earlier bars'))
    expect(screen.getByText('Bars 1–4 of 6')).toBeTruthy()
    await user.click(note('Later bars'))
    // A shorter track opens at its own last step.
    await user.click(openTrack(2))
    expect(screen.getByText('Bar 1 of 1')).toBeTruthy()
  })

  it('keeps each track’s settings, and notes past a shortened loop', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await setNumber('Bars', '2')
    await user.click(note('Bar 2, step 1, E4'))
    await setNumber('Bars', '1')
    expect(screen.queryByRole('button', { name: 'Bar 2, step 1, E4' })).toBeNull()
    await setNumber('Bars', '2')
    expect(isOn('Bar 2, step 1, E4')).toBe(true)
    await user.click(openTrack(2))
    expect(screen.getByRole('spinbutton', { name: 'Bars' })).toHaveProperty('value', '1')
    await user.click(screen.getByRole('switch', { name: 'Mute' }))
    expect(screen.getByText('MUTE')).toBeTruthy()
  })

  it('keeps every note when several are clicked in one update', () => {
    render(<SequencerScreen />)
    act(() => {
      note('Bar 1, step 1, C4').click()
      note('Bar 1, step 1, E4').click()
    })
    expect(isOn('Bar 1, step 1, C4')).toBe(true)
    expect(isOn('Bar 1, step 1, E4')).toBe(true)
  })

  it('ignores a number out of range and shows the last good one again', async () => {
    render(<SequencerScreen />)
    await setNumber('BPM', '999')
    await userEvent.setup().tab()
    expect(screen.getByRole('spinbutton', { name: 'BPM' })).toHaveProperty('value', '99')
  })

  it('lays bars out by the time signature', async () => {
    render(<SequencerScreen />)
    await userEvent
      .setup()
      .selectOptions(screen.getByRole('combobox', { name: 'Time signature' }), '9/8')
    expect(note('Bar 1, step 9, C4')).toBeTruthy()
    expect(screen.getByText('120 BPM 9/8 QNT')).toBeTruthy()
  })
})

describe('TrackScreen', () => {
  it('says how long a note is held', () => {
    const song = setTrack(emptySong(), 0, {
      events: [{ step: 1, key: 4, tick: 0, duration: 96, velocity: 100, quantised: true }],
    })
    render(
      <TrackScreen
        song={song}
        at={{ step: 0, key: 0 }}
        onMove={vi.fn()}
        onOpen={vi.fn()}
        onToggle={vi.fn()}
      />,
    )
    expect(isOn('Bar 1, step 2, E4, held for 2 steps')).toBe(true)
    expect(isOn('Bar 1, step 3, E4')).toBe(false)
  })
})
