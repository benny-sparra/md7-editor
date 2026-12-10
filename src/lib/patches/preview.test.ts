import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PREVIEW_MS, midiNotes, playPatchPreview, type NoteSender } from './preview'

const sent = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map(([bytes]) => [...(bytes as Uint8Array)])

/** Records each note with when it started and stopped. */
function recorder() {
  const sounding = new Map<number, number>()
  const played: [note: number, from: number, to: number][] = []
  const notes: NoteSender = {
    noteOn: (note) => void sounding.set(note, Date.now()),
    noteOff: (note) => {
      played.push([note, sounding.get(note)!, Date.now()])
      sounding.delete(note)
    },
  }
  return { notes, played, sounding }
}

describe('playPatchPreview', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }))
  afterEach(() => vi.useRealTimers())

  it('plays a few notes, then a held chord, and ends within three seconds', () => {
    const { notes, played, sounding } = recorder()
    const onEnd = vi.fn()
    playPatchPreview(notes, onEnd)
    vi.advanceTimersByTime(PREVIEW_MS)

    expect(onEnd).toHaveBeenCalledOnce()
    expect(sounding.size).toBe(0)
    expect(PREVIEW_MS).toBeGreaterThanOrEqual(2000)
    expect(PREVIEW_MS).toBeLessThanOrEqual(3000)
    // Four notes one at a time.
    const run = played.slice(0, 4)
    expect(run.map(([note]) => note)).toEqual([48, 55, 64, 62])
    run.slice(1).forEach(([, from], i) => expect(from).toBeGreaterThan(run[i][2]))
    // Then a chord, held to the end, long enough for a slow attack to swell.
    const chord = played.slice(4)
    expect(chord.map(([note]) => note)).toEqual([48, 55, 64])
    for (const [, from, to] of chord) {
      expect(from).toBe(chord[0][1])
      expect(to).toBe(PREVIEW_MS)
      expect(to - from).toBeGreaterThanOrEqual(1500)
    }
  })

  it('sends on the given channel', () => {
    const send = vi.fn()
    playPatchPreview(midiNotes(send, 10), () => {})
    vi.advanceTimersByTime(0)
    expect(sent(send)).toEqual([[0x99, 48, 100]])
  })

  it('releases every sounding note on stop, and cancels the rest', () => {
    const { notes, played, sounding } = recorder()
    const onEnd = vi.fn()
    const stop = playPatchPreview(notes, onEnd)
    // In the held chord.
    vi.advanceTimersByTime(2000)
    expect([...sounding.keys()]).toEqual([48, 55, 64])
    stop()
    expect(sounding.size).toBe(0)
    const count = played.length
    vi.advanceTimersByTime(PREVIEW_MS)
    expect(played).toHaveLength(count)
    expect(onEnd).not.toHaveBeenCalled()
  })
})
