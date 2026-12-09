import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { fakeDevice, withDevice } from './test/fake-device'
import { useMidiRecorder } from './use-midi-recorder'
import { useMonitor } from './use-monitor'

async function renderRecorder(maxEvents?: number) {
  const device = fakeDevice()
  const hook = renderHook(
    () => {
      const monitor = useMonitor()
      return { monitor, recorder: useMidiRecorder(monitor.actions.subscribe, { maxEvents }) }
    },
    { wrapper: withDevice(device) },
  )
  await waitFor(() => expect(hook.result.current.monitor.state.connection).toBe('connected'))
  return { device, result: hook.result }
}

/** The track's channel messages, which follow the 22-byte header and 7-byte tempo. */
const trackBytes = (bytes: Uint8Array) => Array.from(bytes.subarray(29))

describe('useMidiRecorder', () => {
  it('records only while on and saves the take as a MIDI file', async () => {
    const { device, result } = await renderRecorder()
    act(() => device.md7.press(60, 100))
    act(() => device.md7.release(60))

    act(() => result.current.recorder.start())
    expect(result.current.recorder).toMatchObject({ recording: true, notes: 0, result: null })
    act(() => {
      device.md7.press(64, 90)
      device.md7.release(64)
    })
    expect(result.current.recorder.notes).toBe(1)
    act(() => result.current.recorder.stop())

    expect(result.current.recorder).toMatchObject({ recording: false, notes: 1, result: 'saved' })
    expect(device.downloads).toHaveLength(1)
    const [{ bytes, fileName, type }] = device.downloads
    expect(fileName).toMatch(/^md7-take-\d{8}-\d{6}\.mid$/)
    expect(type).toBe('audio/midi')
    // E4 on and off, without the CC1 mirrors; C4 came before the take.
    const track = trackBytes(bytes)
    expect(track.slice(0, 4)).toEqual([0x00, 0x90, 64, 90])
    expect(track).toContain(0x80)
    expect(track.join()).not.toContain('144,60,')

    act(() => device.md7.press(67))
    expect(result.current.recorder.notes).toBe(1)
  })

  it('saves nothing when no note was played', async () => {
    const { device, result } = await renderRecorder()
    act(() => result.current.recorder.start())
    act(() => result.current.recorder.stop())
    expect(result.current.recorder.result).toBe('empty')
    expect(device.downloads).toEqual([])
  })

  it('stops and saves a take that reaches the limit', async () => {
    const { device, result } = await renderRecorder(4)
    act(() => result.current.recorder.start())
    act(() => {
      for (const note of [60, 62, 64]) {
        device.md7.press(note)
        device.md7.release(note)
      }
    })
    expect(result.current.recorder).toMatchObject({ recording: false, notes: 2, result: 'full' })
    expect(device.downloads).toHaveLength(1)
  })
})
