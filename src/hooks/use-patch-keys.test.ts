import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MidiAccess } from '@/lib/midi/midi-access'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { SHORT_NOTE_MS, usePatchKeys } from './use-patch-keys'

function renderKeys(device: FakeDevice, options?: { deviceSupported: boolean }) {
  return renderHook(() => usePatchKeys(options), { wrapper: withDevice(device) })
}

describe('usePatchKeys', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('loads the synth on the first key, and holds each note until its key is let go', async () => {
    const device = fakeDevice()
    const { result } = renderKeys(device)
    expect(device.synth.loads).toBe(0)

    await act(() => result.current.press(60, 'v0Z'))
    await act(() => result.current.press(64, 'v0Z'))
    expect([...device.synth.sounding]).toEqual([60, 64])
    expect(result.current.held).toEqual([60, 64])
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect([...device.synth.sounding]).toEqual([60, 64])

    act(() => result.current.release(60))
    expect([...device.synth.sounding]).toEqual([64])
    expect(result.current.held).toEqual([64])
  })

  it('starts a note once however often its key repeats', async () => {
    const device = fakeDevice()
    const { result } = renderKeys(device)
    await act(() => result.current.press(60, 'v0Z'))
    await act(() => result.current.press(60, 'v0Z'))
    expect(device.synth.notes).toEqual([60])
  })

  it('plays a short note for a key let go while the synth was loading', async () => {
    const device = fakeDevice()
    device.synth.slow = true
    const { result } = renderKeys(device)
    let pressed!: Promise<void>
    act(() => {
      pressed = result.current.press(60, 'v0Z')
    })
    expect(result.current.loading).toBe(true)
    act(() => result.current.release(60))
    await act(async () => {
      device.synth.finishLoading()
      await pressed
    })
    expect(result.current.loading).toBe(false)
    expect([...device.synth.sounding]).toEqual([60])
    act(() => {
      vi.advanceTimersByTime(SHORT_NOTE_MS)
    })
    expect(device.synth.sounding.size).toBe(0)
  })

  it('releases every note when the window loses focus, or the keyboard goes', async () => {
    const device = fakeDevice()
    const { result, unmount } = renderKeys(device)
    await act(() => result.current.press(60, 'v0Z'))
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(device.synth.sounding.size).toBe(0)
    expect(result.current.held).toEqual([])

    await act(() => result.current.press(62, 'v0Z'))
    unmount()
    expect(device.synth.sounding.size).toBe(0)
  })

  it('plays nothing if the keyboard went while the synth was loading', async () => {
    const device = fakeDevice()
    device.synth.slow = true
    const { result, unmount } = renderKeys(device)
    let pressed!: Promise<void>
    act(() => {
      pressed = result.current.press(60, 'v0Z')
    })
    unmount()
    await act(async () => {
      device.synth.finishLoading()
      await pressed
    })
    expect(device.synth.notes).toEqual([])
  })

  it('sends the keys to the MD-7 once it can be played', async () => {
    const device = fakeDevice()
    const send = vi.fn()
    device.requestMidi = () =>
      Promise.resolve({
        outputs: () => [{ ...device.md7.input, id: 'out' }],
        send,
      } as unknown as MidiAccess)
    const { result } = renderKeys(device, { deviceSupported: true })
    await act(() => result.current.press(60, 'v0Z'))
    act(() => result.current.release(60))
    expect(send.mock.calls.map(([, bytes]) => [...(bytes as Uint8Array)])).toEqual([
      [0x90, 60, 100],
      [0x80, 60, 0],
    ])
    expect(device.synth.loads).toBe(0)
  })

  it('gives the synth’s failure as a code, with nothing held', async () => {
    const device = fakeDevice()
    device.synth.failWith = 'synth.not-isolated'
    const { result } = renderKeys(device)
    await act(() => result.current.press(60, 'v0Z'))
    expect(result.current.error).toBe('synth.not-isolated')
    expect(result.current.loading).toBe(false)
    expect(result.current.held).toEqual([])
  })
})
