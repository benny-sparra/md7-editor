import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MidiAccessError, type MidiAccess } from '@/lib/midi/midi-access'
import { PREVIEW_NOTE_MS } from '@/lib/patches/preview'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { usePatchPreview } from './use-patch-preview'

function renderPreview(device: FakeDevice, options?: { deviceSupported: boolean }) {
  return renderHook(() => usePatchPreview(options), { wrapper: withDevice(device) })
}

/** A device whose MD-7 takes MIDI, as one with newer firmware would. */
function withMd7Output(device: FakeDevice) {
  const send = vi.fn()
  const midi = {
    outputs: () => [{ ...device.md7.input, id: 'out' }],
    send,
  } as unknown as MidiAccess
  device.requestMidi = () => Promise.resolve(midi)
  return send
}

describe('usePatchPreview', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('plays in the browser while the MD-7 can’t be played, without asking for MIDI', async () => {
    const device = fakeDevice()
    const requestMidi = vi.spyOn(device, 'requestMidi')
    const { result } = renderPreview(device)
    expect(result.current.deviceSupported).toBe(false)

    await act(() => result.current.play(0, 'v0Z'))
    expect(result.current.playing).toBe(0)
    act(() => {
      vi.advanceTimersByTime(PREVIEW_NOTE_MS * 3)
    })
    expect(device.synth.patches).toEqual(['v0Z'])
    expect(device.synth.notes).toEqual([48, 52, 55])
    expect(device.synth.sounding.size).toBe(0)
    expect(result.current.playing).toBeNull()
    expect(requestMidi).not.toHaveBeenCalled()
  })

  it('sends the notes to the MD-7 once it can be played, leaving the browser’s synth alone', async () => {
    const device = fakeDevice()
    const send = withMd7Output(device)
    const { result } = renderPreview(device, { deviceSupported: true })
    await act(() => result.current.play(0, 'v0Z'))
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect([...send.mock.calls[0][1]]).toEqual([0x90, 48, 100])
    expect(device.synth.loads).toBe(0)
  })

  it('falls back to the browser with no MD-7, or with MIDI refused', async () => {
    const device = fakeDevice()
    // The virtual MD-7 has no output, like one that isn't there.
    const { result } = renderPreview(device, { deviceSupported: true })
    await act(() => result.current.play(0, 'v0Z'))
    expect(device.synth.patches).toEqual(['v0Z'])

    device.midiError = new MidiAccessError('permission-denied')
    await act(() => result.current.play(1, 'v1Z'))
    expect(device.synth.patches).toEqual(['v0Z', 'v1Z'])
    expect(result.current.error).toBeNull()
  })

  it('reports the MIDI failure for a patch the browser can’t play', async () => {
    const device = fakeDevice()
    device.midiError = new MidiAccessError('permission-denied')
    const { result } = renderPreview(device, { deviceSupported: true })
    await act(() => result.current.play(128, null))
    expect(result.current.error).toBe('midi.permission-denied')
    expect(result.current.playing).toBeNull()
  })

  it('silences the synth when another patch starts or the screen goes', async () => {
    const device = fakeDevice()
    const { result, unmount } = renderPreview(device)
    await act(() => result.current.play(0, 'v0Z'))
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect([...device.synth.sounding]).toEqual([48])
    await act(() => result.current.play(1, 'v1Z'))
    expect(device.synth.sounding.size).toBe(0)
    act(() => {
      vi.advanceTimersByTime(0)
    })
    unmount()
    expect(device.synth.sounding.size).toBe(0)
  })

  it('gives the synth’s failure as a code', async () => {
    const device = fakeDevice()
    device.synth.failWith = 'synth.not-isolated'
    const { result } = renderPreview(device)
    await act(() => result.current.play(0, 'v0Z'))
    expect(result.current.error).toBe('synth.not-isolated')
    expect(result.current.loading).toBe(false)
    expect(result.current.playing).toBeNull()
  })
})
