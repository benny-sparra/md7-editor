import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { setTrack } from '@/lib/sequencer/edit'
import { emptySong } from '@/lib/sequencer/song'
import { SequencerScreen } from './sequencer-screen'
import { TrackStrips } from './track-strips'

afterEach(cleanup)

const button = (name: string) => screen.getByRole('button', { name })
const keys = (place: string) => screen.getByRole('toolbar', { name: `Notes on ${place}` })

async function setNumber(name: string, value: string) {
  const user = userEvent.setup()
  const field = screen.getByRole('spinbutton', { name })
  await user.clear(field)
  await user.type(field, value)
}

describe('SequencerScreen', () => {
  it('shows all four tracks, with the steps one tab stop moved by the arrow keys', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    const grid = screen.getByRole('grid', { name: 'Tracks and steps' })
    expect(within(grid).getAllByRole('row')).toHaveLength(4)
    const stops = within(grid)
      .getAllByRole('button')
      .filter((step) => step.tabIndex === 0)
    expect(stops).toEqual([button('Track 1, bar 1, step 1: empty')])

    stops[0].focus()
    await user.keyboard('{ArrowRight}{ArrowDown}')
    expect(document.activeElement).toBe(button('Track 2, bar 1, step 2: empty'))
    expect(keys('track 2, bar 1, step 2')).toBeTruthy()
    await user.keyboard('{End}{ArrowRight}')
    expect(document.activeElement).toBe(button('Track 2, bar 1, step 4: empty'))
    await user.keyboard('{Home}{ArrowUp}{ArrowUp}')
    expect(document.activeElement).toBe(button('Track 1, bar 1, step 1: empty'))
  })

  it('puts notes on the chosen step with the keys, and takes them off', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await user.click(button('Track 3, bar 1, step 2: empty'))
    await user.click(button('G4'))
    await user.click(button('C4'))
    expect(button('Track 3, bar 1, step 2: C4, G4')).toBeTruthy()
    expect(button('G4').getAttribute('aria-pressed')).toBe('true')
    await user.click(button('G4'))
    expect(button('Track 3, bar 1, step 2: C4')).toBeTruthy()
    await user.click(button('Clear'))
    expect(button('Track 3, bar 1, step 2: empty')).toBeTruthy()
    expect(button('Clear')).toHaveProperty('disabled', true)
  })

  it('plays the keys from the computer keyboard, says so, and empties a step with Delete', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    button('Track 1, bar 1, step 1: empty').focus()
    await user.keyboard('ad')
    expect(document.activeElement).toBe(button('Track 1, bar 1, step 1: C4, E4'))
    expect(screen.getByText('E4 added')).toBeTruthy()
    await user.keyboard('a')
    expect(screen.getByText('C4 removed')).toBeTruthy()
    await user.keyboard('{Delete}')
    expect(document.activeElement).toBe(button('Track 1, bar 1, step 1: empty'))
  })

  it('makes the keys one tab stop, moved with the arrow keys', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    button('C4').focus()
    await user.keyboard('{ArrowRight}{ArrowRight}{Enter}')
    expect(document.activeElement).toBe(button('D4'))
    expect(button('Track 1, bar 1, step 1: D4')).toBeTruthy()
    const stops = within(keys('track 1, bar 1, step 1'))
      .getAllByRole('button')
      .filter((key) => key.hasAttribute('data-key') && key.tabIndex === 0)
    expect(stops).toEqual([button('D4')])
  })

  it('turns the page past its edge, and with its buttons', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await setNumber('Bars', '6')
    expect(screen.getByText('Bars 1–4 of 6')).toBeTruthy()
    await user.click(button('Track 1, bar 4, step 4: empty'))
    await user.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(button('Track 1, bar 5, step 1: empty'))
    expect(screen.getByText('Bars 5–6 of 6')).toBeTruthy()
    await user.click(button('Earlier bars'))
    // From a track that stops short, the next page is the longest track's.
    await user.click(button('Track 2, bar 1, step 1: empty'))
    await user.click(button('Later bars'))
    expect(keys('track 1, bar 5, step 1')).toBeTruthy()
  })

  it('keeps each track’s settings, and notes past a shortened loop', async () => {
    const user = userEvent.setup()
    render(<SequencerScreen />)
    await setNumber('Bars', '2')
    await user.click(button('Track 1, bar 2, step 1: empty'))
    await user.click(button('E4'))
    await setNumber('Bars', '1')
    expect(keys('track 1, bar 1, step 4')).toBeTruthy()
    await setNumber('Bars', '2')
    expect(button('Track 1, bar 2, step 1: E4')).toBeTruthy()
    await user.click(button('Track 2, bar 1, step 1: empty'))
    expect(screen.getByRole('spinbutton', { name: 'Bars' })).toHaveProperty('value', '1')
    await user.click(screen.getByRole('switch', { name: 'Mute' }))
    expect(screen.getByText('MUTE')).toBeTruthy()
  })

  it('keeps every note when several are pressed in one update', () => {
    render(<SequencerScreen />)
    act(() => {
      button('C4').click()
      button('E4').click()
    })
    expect(button('Track 1, bar 1, step 1: C4, E4')).toBeTruthy()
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
    expect(button('Track 1, bar 1, step 9: empty')).toBeTruthy()
    expect(screen.getByText('120 BPM 9/8 QNT')).toBeTruthy()
  })
})

describe('TrackStrips', () => {
  it('says how long a note is held', () => {
    const song = setTrack(emptySong(), 0, {
      events: [{ step: 1, key: 4, tick: 0, duration: 96, velocity: 100, quantised: true }],
    })
    render(
      <TrackStrips song={song} at={{ track: 0, step: 0 }} onMove={vi.fn()} onClear={vi.fn()} />,
    )
    expect(button('Track 1, bar 1, step 2: E4 held for 2 steps')).toBeTruthy()
    expect(button('Track 1, bar 1, step 3: empty')).toBeTruthy()
  })
})
