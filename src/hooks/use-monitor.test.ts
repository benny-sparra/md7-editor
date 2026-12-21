import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MidiAccessError } from '@/lib/midi/midi-access'
import { createVirtualMd7 } from '@/lib/midi/virtual-md7'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { useMonitor } from './use-monitor'

async function renderMonitor(device: FakeDevice = fakeDevice(), autoConnect = true) {
  const hook = renderHook(() => useMonitor({ autoConnect }), { wrapper: withDevice(device) })
  await waitFor(() => expect(hook.result.current.state.access).not.toBe('requesting'))
  return { device, ...hook }
}

/** What the browser says about the MIDI permission; jsdom has no Permissions API of its own. */
function stubMidiPermission(state: PermissionState) {
  const query = vi.fn().mockResolvedValue({ state })
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query } })
  return query
}

describe('useMonitor', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'permissions')
  })

  it('connects without being asked when MIDI is already allowed', async () => {
    const query = stubMidiPermission('granted')
    const { result } = await renderMonitor(fakeDevice(), false)
    await waitFor(() => expect(result.current.state.access).toBe('ready'))
    expect(query).toHaveBeenCalledWith({ name: 'midi', sysex: true })
  })

  it.each(['prompt', 'denied'] as const)(
    'doesn’t connect by itself while the permission is %s',
    async (permission) => {
      const query = stubMidiPermission(permission)
      const device = fakeDevice()
      const requestMidi = vi.spyOn(device, 'requestMidi')
      const { result } = await renderMonitor(device, false)
      await act(async () => {
        await query.mock.results[0]?.value
      })
      expect(requestMidi).not.toHaveBeenCalled()
      expect(result.current.state.access).toBe('idle')
    },
  )

  it('connects and auto-selects the MD-7', async () => {
    const { result, device } = await renderMonitor()
    expect(result.current.state).toMatchObject({
      access: 'ready',
      error: null,
      selectedId: device.md7.input.id,
      autoDetect: true,
      connection: 'connected',
    })
    expect(result.current.state.inputs.map((input) => input.name)).toEqual(['MD-7 MIDI + HID'])
  })

  it('shows keys, velocity, channel and the log as the MD-7 plays', async () => {
    const { result, device } = await renderMonitor()
    act(() => {
      device.md7.channel = 3
      device.md7.press(60, 90)
      device.md7.press(84, 40)
    })
    expect(result.current.state.monitor).toMatchObject({
      heldNotes: [60],
      outsideNotes: [84],
      lastVelocity: 40,
      channel: 3,
      noteCount: 2,
    })
    // Note on plus velocity mirror for each key.
    expect(result.current.log.entries()).toHaveLength(4)
    act(() => device.md7.release(60))
    expect(result.current.state.monitor.heldNotes).toEqual([])
    act(() => result.current.actions.reset())
    expect(result.current.log.entries()).toEqual([])
  })

  it('renders nothing for SysEx or clock, and still logs them', async () => {
    const device = fakeDevice()
    let renders = 0
    const { result } = renderHook(
      () => {
        renders++
        return useMonitor()
      },
      { wrapper: withDevice(device) },
    )
    await waitFor(() => expect(result.current.state.connection).toBe('connected'))
    renders = 0
    for (let i = 0; i < 100; i++) act(() => device.md7.emit(0xf0, 0x7d, 0xf7))
    act(() => device.md7.emit(0xf8))
    expect(renders).toBe(0)
    expect(result.current.log.entries()).toHaveLength(101)
  })

  it('passes every message to subscribers as it arrives, until they unsubscribe', async () => {
    const { result, device } = await renderMonitor()
    const seen: string[] = []
    const unsubscribe = result.current.actions.subscribe((event) =>
      seen.push(event.type === 'cc' ? `cc${event.controller}` : `${event.type} ${event.bytes[1]}`),
    )
    // A tap shorter than a render: both halves still arrive.
    act(() => {
      device.md7.press(62, 100)
      device.md7.release(62)
    })
    expect(seen).toEqual(['note-on 62', 'cc105', 'note-off 62', 'cc105'])
    unsubscribe()
    act(() => device.md7.press(64))
    expect(seen).toHaveLength(4)
  })

  it('shows a disconnect and releases held keys', async () => {
    const { result, device } = await renderMonitor()
    act(() => device.md7.press(62))
    act(() => device.md7.disconnect())
    expect(result.current.state.connection).toBe('disconnected')
    expect(result.current.state.monitor.heldNotes).toEqual([])
    act(() => device.md7.reconnect())
    expect(result.current.state.connection).toBe('connected')
    act(() => device.md7.press(64))
    expect(result.current.state.monitor.heldNotes).toEqual([64])
  })

  it('reports no MD-7 until one is plugged in', async () => {
    const device = fakeDevice()
    device.midi.remove(device.md7)
    const { result } = await renderMonitor(device)
    expect(result.current.state).toMatchObject({ connection: 'no-md7', selectedId: null })
    const ble = createVirtualMd7({ transport: 'ble' })
    act(() => device.midi.add(ble))
    expect(result.current.state).toMatchObject({
      connection: 'connected',
      selectedId: 'virtual-md7-ble',
    })
  })

  it('lets the user pick an input by hand, and go back to auto-detection', async () => {
    const device = fakeDevice()
    const keyboard = {
      ...createVirtualMd7({ id: 'keys' }),
      get input() {
        return {
          id: 'keys',
          name: 'Keystation',
          manufacturer: 'M-Audio',
          state: 'connected' as const,
        }
      },
    }
    device.midi.add(keyboard)
    const { result } = await renderMonitor(device)
    act(() => result.current.actions.select('keys'))
    expect(result.current.state).toMatchObject({ selectedId: 'keys', autoDetect: false })
    act(() => device.md7.press(60))
    expect(result.current.state.monitor.noteCount).toBe(0)
    act(() => result.current.actions.select(null))
    expect(result.current.state.selectedId).toBe(device.md7.input.id)
  })

  it('waits for connect() when not auto-connecting', async () => {
    const { result } = await renderMonitor(fakeDevice(), false)
    expect(result.current.state.access).toBe('idle')
    await act(() => result.current.actions.connect())
    expect(result.current.state.access).toBe('ready')
  })

  it('reports MIDI permission denied, and can ask again', async () => {
    const device = fakeDevice()
    device.midiError = new MidiAccessError('permission-denied')
    const { result } = await renderMonitor(device)
    expect(result.current.state).toMatchObject({
      access: 'error',
      error: 'midi.permission-denied',
      connection: 'no-md7',
    })
    device.midiError = null
    let ok = false
    await act(async () => {
      ok = await result.current.actions.connect()
    })
    expect(ok).toBe(true)
    expect(result.current.state).toMatchObject({ access: 'ready', error: null })
  })
})
