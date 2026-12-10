import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PREVIEW_NOTE_MS, midiNotes, playPatchPreview } from './preview'

const sent = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map(([bytes]) => [...(bytes as Uint8Array)])

describe('playPatchPreview', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('plays C3, E3 and G3 for half a second each, then ends', () => {
    const send = vi.fn()
    const onEnd = vi.fn()
    playPatchPreview(midiNotes(send), onEnd)

    vi.advanceTimersByTime(0)
    expect(sent(send)).toEqual([[0x90, 48, 100]])
    vi.advanceTimersByTime(PREVIEW_NOTE_MS)
    expect(sent(send).slice(1)).toEqual([
      [0x80, 48, 0],
      [0x90, 52, 100],
    ])
    vi.advanceTimersByTime(PREVIEW_NOTE_MS * 2)
    expect(sent(send).slice(3)).toEqual([
      [0x80, 52, 0],
      [0x90, 55, 100],
      [0x80, 55, 0],
    ])
    expect(onEnd).toHaveBeenCalledOnce()
  })

  it('sends on the given channel', () => {
    const send = vi.fn()
    playPatchPreview(midiNotes(send, 10), () => {})
    vi.advanceTimersByTime(0)
    expect(sent(send)).toEqual([[0x99, 48, 100]])
  })

  it('stops the sounding note and cancels the rest', () => {
    const send = vi.fn()
    const onEnd = vi.fn()
    const stop = playPatchPreview(midiNotes(send), onEnd)
    vi.advanceTimersByTime(PREVIEW_NOTE_MS)
    stop()
    vi.advanceTimersByTime(PREVIEW_NOTE_MS * 3)
    expect(sent(send)).toEqual([
      [0x90, 48, 100],
      [0x80, 48, 0],
      [0x90, 52, 100],
      [0x80, 52, 0],
    ])
    expect(onEnd).not.toHaveBeenCalled()
  })
})
