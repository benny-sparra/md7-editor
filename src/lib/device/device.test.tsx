import { act, render, renderHook, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { fakeDevice } from '@/hooks/test/fake-device'
import { CardStoreError } from '@/lib/card/card-store'
import { MidiAccessError, type MidiAccess } from '@/lib/midi/midi-access'
import { SetSyncError } from '@/lib/sets/errors'
import { WorkspaceError } from '@/lib/workspace/errors'
import { playbackRate, trimSeconds, wavToAudioBuffer } from './audio'
import { cardFileName, sanitiseStem } from './card-file-name'
import { DeviceProvider, useDevice } from './device-provider'
import { toDeviceErrorCode } from './errors'
import { isEmulatorMode, loadDevice } from './load-device'
import { browserAudioContext, createRealDevice, memoiseMidi } from './real-device'
import type { Device } from './types'

function ShowKind() {
  return <p>{useDevice().kind}</p>
}

describe('DeviceProvider', () => {
  it('supplies the device it is given', () => {
    const device = fakeDevice()
    const { result } = renderHook(() => useDevice(), {
      wrapper: ({ children }) => <DeviceProvider device={device}>{children}</DeviceProvider>,
    })
    expect(result.current).toBe(device)
  })

  it('shows the fallback while a device loads', async () => {
    let resolve: (device: Device) => void = () => {}
    const pending = new Promise<Device>((done) => (resolve = done))
    await act(async () => {
      render(
        <DeviceProvider device={pending} fallback={<p>loading</p>}>
          <ShowKind />
        </DeviceProvider>,
      )
    })
    expect(screen.getByText('loading')).toBeTruthy()
    await act(async () => {
      resolve(fakeDevice())
      await pending
    })
    expect(screen.getByText('emulated')).toBeTruthy()
  })

  it('loads the device from the URL when none is given', async () => {
    window.history.replaceState(null, '', '/?emulator=0')
    await act(async () => {
      render(
        <DeviceProvider>
          <ShowKind />
        </DeviceProvider>,
      )
    })
    expect(screen.getByText('real')).toBeTruthy()
    window.history.replaceState(null, '', '/')
  })

  it('needs a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useDevice())).toThrow(/DeviceProvider/)
    vi.restoreAllMocks()
  })
})

describe('loadDevice', () => {
  it('turns the emulator on with ?emulator=1, off with ?emulator=0, else in dev', () => {
    expect(isEmulatorMode('?emulator=1', false)).toBe(true)
    expect(isEmulatorMode('?emulator=0', true)).toBe(false)
    expect(isEmulatorMode('', true)).toBe(true)
    expect(isEmulatorMode('?other=1', false)).toBe(false)
  })

  it('loads the emulator chunk or the real device', async () => {
    expect((await loadDevice('?emulator=1', false)).kind).toBe('emulated')
    expect((await loadDevice('', false)).kind).toBe('real')
  })
})

describe('createRealDevice', () => {
  it('uses the browser picker, Web MIDI and the browser workspace', async () => {
    const device = createRealDevice()
    expect(device.kind).toBe('real')
    expect(device.emulator).toBeUndefined()
    expect(device.sets.constructor.name).toBe('IdbSetStore')
    // jsdom has none of these.
    expect(device.cardSupport.picker).toBe(false)
    await expect(device.openCard()).rejects.toBeInstanceOf(CardStoreError)
    await expect(device.requestMidi()).rejects.toMatchObject({ code: 'insecure-context' })
    expect(device.createAudioContext()).toBeNull()
    expect(browserAudioContext()).toBeNull()
  })

  it('asks for MIDI once, and again after a refusal', async () => {
    const access = { inputs: () => [] } as unknown as MidiAccess
    const open = vi
      .fn<() => Promise<MidiAccess>>()
      .mockRejectedValueOnce(new MidiAccessError('permission-denied'))
      .mockResolvedValue(access)
    const request = memoiseMidi(open)
    await expect(request()).rejects.toMatchObject({ code: 'permission-denied' })
    expect(await request()).toBe(access)
    expect(await request()).toBe(access)
    expect(open).toHaveBeenCalledTimes(2)
  })
})

describe('toDeviceErrorCode', () => {
  it('prefixes each error class', () => {
    expect(toDeviceErrorCode(new CardStoreError('quota'))).toBe('card.quota')
    expect(toDeviceErrorCode(new WorkspaceError('quota'))).toBe('workspace.quota')
    expect(toDeviceErrorCode(new MidiAccessError('unsupported'))).toBe('midi.unsupported')
    // Sync failures keep the card's code; the Library's own are `sets.*`.
    expect(toDeviceErrorCode(new SetSyncError('quota', 'wav', 'A.wav'))).toBe('card.quota')
    expect(toDeviceErrorCode(new SetSyncError('sample-missing', 'export', 'A.wav'))).toBe(
      'sets.sample-missing',
    )
    expect(toDeviceErrorCode(new Error('x'))).toBe('unknown')
  })
})

describe('cardFileName', () => {
  it('sanitises names to the characters and length the device handles', () => {
    expect(sanitiseStem('Kick (808) — hard.aiff')).toBe('Kick _808_ _ har')
    expect(sanitiseStem('Café.wav')).toBe('Cafe')
    expect(sanitiseStem('A very long sample name.wav')).toBe('A very long samp')
    expect(sanitiseStem('...')).toBe('SAMPLE')
  })

  it('picks a name whose first 20 characters are free in the folder', () => {
    expect(cardFileName('kick.wav', 'samples', [])).toBe('samples/kick.wav')
    expect(cardFileName('kick.wav', '', ['KICK.wav', 'kick_2.wav'])).toBe('kick_3.wav')
    expect(cardFileName('A very long sample', 'x', ['A very long samp.wav'])).toBe(
      'x/A very long sa_2.wav',
    )
  })
})

describe('audio', () => {
  it('maps base_note and fine_cents to a playback rate (ref 06 §6)', () => {
    expect(playbackRate(60, 0)).toBe(1)
    expect(playbackRate(72, 0)).toBe(2)
    expect(playbackRate(48, 0)).toBe(0.5)
    expect(playbackRate(60, 1200)).toBe(2)
  })

  it('turns a trim into seconds, with end 0 meaning end of file', () => {
    expect(trimSeconds(0, 0, 48_000, 48_000)).toEqual({ offset: 0, duration: 1 })
    expect(trimSeconds(12_000, 24_000, 48_000, 48_000)).toEqual({ offset: 0.25, duration: 0.25 })
    expect(trimSeconds(100, 99_999, 200, 100)).toEqual({ offset: 1, duration: 1 })
  })

  it('decodes 16-bit PCM itself and hands other formats to the browser', async () => {
    const { md7Wav, makeWav } = await import('@/test/fixtures/wav')
    const { readWavInfo } = await import('@/lib/wav/read')
    const { FakeAudioContext } = await import('@/hooks/test/fake-device')
    const context = new FakeAudioContext()
    const bytes = md7Wav(100, 2)
    const info = readWavInfo(bytes)
    if (info.status !== 'ok') throw new Error('bad fixture')
    const buffer = await wavToAudioBuffer(context, bytes, info.info)
    expect(buffer.numberOfChannels).toBe(2)
    expect(buffer.length).toBe(100)
    expect(Math.max(...buffer.getChannelData(0).map(Math.abs))).toBeGreaterThan(0)

    const float = makeWav({ formatTag: 3, bitsPerSample: 32, frames: 10 })
    const floatInfo = readWavInfo(float)
    if (floatInfo.status !== 'ok') throw new Error('bad fixture')
    await expect(wavToAudioBuffer(context, float, floatInfo.info)).rejects.toThrow('fake')
  })
})
