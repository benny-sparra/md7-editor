import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import type { SlotRecord } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import { makeWav, md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { useAudition } from './use-audition'

const record = (extra: Partial<SlotRecord> = {}): SlotRecord => ({
  slot: 258,
  file: 'KICK.wav',
  start: 4800,
  end: 14_400,
  sample_rate_hz: 48_000,
  channels: 1,
  frames: 24_000,
  duration_ms: 500,
  pitch: { mode: 'original', base_note: 72, fine_cents: 0 },
  ...extra,
})

function renderAudition(device: FakeDevice = fakeDevice()) {
  return { device, ...renderHook(() => useAudition(), { wrapper: withDevice(device) }) }
}

describe('useAudition', () => {
  it('plays a slot with its trim and transpose', async () => {
    const { result, device } = renderAudition()
    const store = new MemoryCardStore([['KICK.wav', md7Wav(24_000)]])
    let ok = false
    await act(async () => {
      ok = await result.current.actions.playSlot(store, record())
    })
    expect(ok).toBe(true)
    expect(result.current.state).toEqual({ playing: 'slot:258', error: null })
    const [context] = device.audio
    expect(context.state).toBe('running')
    const [source] = context.sources
    expect(source.buffer?.length).toBe(24_000)
    expect(source.buffer?.sampleRate).toBe(48_000)
    // base_note 72 plays an octave up (ref 06 §6).
    expect(source.playbackRate.value).toBe(2)
    expect(source.started).toEqual([0, 0.1, 0.2])
    act(() => source.end())
    expect(result.current.state.playing).toBeNull()
  })

  it('plays a library sample with trim and tuning given', async () => {
    const { result, device } = renderAudition()
    const bytes = md7Wav(4800, 2)
    const info = readWavInfo(bytes)
    if (info.status !== 'ok') throw new Error('bad fixture')
    const sample = await device.library.add({
      name: 'S',
      fileName: 'S.wav',
      original: bytes,
      originalInfo: info.info,
      md7: bytes,
      md7Info: info.info,
    })
    await act(() => result.current.actions.playSample(sample.id, { semitones: -12, cents: 0 }))
    expect(result.current.state.playing).toBe(`sample:${sample.id}`)
    const [source] = device.audio[0].sources
    expect(source.playbackRate.value).toBe(0.5)
    expect(source.started).toEqual([0, 0, 0.1])
    expect(source.buffer?.numberOfChannels).toBe(2)
  })

  it('plays WAV bytes that are not saved anywhere, as they are', async () => {
    const { result, device } = renderAudition()
    await act(() => result.current.actions.playBytes('edit:258', md7Wav(2400)))
    expect(result.current.state.playing).toBe('edit:258')
    const [source] = device.audio[0].sources
    expect(source.buffer?.length).toBe(2400)
    expect(source.playbackRate.value).toBe(1)
  })

  it('reports the frame now playing from the audio clock, until it ends', async () => {
    const { result, device } = renderAudition()
    const store = new MemoryCardStore([['KICK.wav', md7Wav(24_000)]])
    expect(result.current.actions.position()).toBeNull()
    // Trimmed from 4800 and an octave up, so a tenth of a second plays 9600 frames.
    await act(() => result.current.actions.playSlot(store, record()))
    const [context] = device.audio
    expect(result.current.actions.position()).toBe(4800)
    context.currentTime += 0.1
    expect(result.current.actions.position()).toBeCloseTo(14_400)
    context.currentTime += 1
    expect(result.current.actions.position()).toBeCloseTo(14_400)
    act(() => context.sources[0].end())
    expect(result.current.actions.position()).toBeNull()
  })

  it('loops the trim, follows trim and tuning changes, and finishes the pass when unlooped', async () => {
    const { result, device } = renderAudition()
    const store = new MemoryCardStore([['KICK.wav', md7Wav(24_000)]])
    // Trim 4800..14400 at 48 kHz, an octave up: 96,000 frames a second.
    await act(() => result.current.actions.playSlot(store, record(), { loop: true }))
    const [context] = device.audio
    const [source] = context.sources
    expect(source.loop).toBe(true)
    expect(source.loopStart).toBeCloseTo(0.1)
    expect(source.loopEnd).toBeCloseTo(0.3)
    // Two duration arguments would end the loop, so only the offset is passed.
    expect(source.started).toEqual([0, 0.1])
    // 0.125 s is 12,000 frames: one 9,600-frame pass and 2,400 into the next.
    context.currentTime = 0.125
    expect(result.current.actions.position()).toBeCloseTo(7200)

    // At the original pitch the loop moves to 0..4800 frames; we are past it, so it wraps.
    act(() => result.current.actions.retune({ start: 0, end: 4800, semitones: 0, cents: 0 }))
    expect(source.loopStart).toBe(0)
    expect(source.loopEnd).toBeCloseTo(0.1)
    expect(source.playbackRate.value).toBe(1)
    expect(result.current.actions.position()).toBe(0)
    context.currentTime = 0.15
    expect(result.current.actions.position()).toBeCloseTo(1200)

    // Off: 3,600 frames are left in this pass, 0.075 s at 48,000 frames a second.
    act(() => result.current.actions.setLoop(false))
    expect(source.loop).toBe(false)
    expect(source.stopAt).toBeCloseTo(0.225)
  })

  it('stops what is playing when something else starts, and on stop()', async () => {
    const { result, device } = renderAudition()
    const store = new MemoryCardStore([['KICK.wav', md7Wav(24_000)]])
    await act(() => result.current.actions.playSlot(store, record()))
    await act(() => result.current.actions.playSlot(store, record({ slot: 259 })))
    const [first, second] = device.audio[0].sources
    expect(first.stopped).toBe(true)
    // The first one's ended event no longer changes anything.
    act(() => first.end())
    expect(result.current.state.playing).toBe('slot:259')
    act(() => result.current.actions.stop())
    expect(second.stopped).toBe(true)
    expect(result.current.state.playing).toBeNull()
    expect(device.audio).toHaveLength(1)
  })

  it('drops a play that a newer one overtook while loading', async () => {
    const { result, device } = renderAudition()
    const store = new MemoryCardStore([['KICK.wav', md7Wav(24_000)]])
    let first: Promise<boolean> = Promise.resolve(true)
    await act(async () => {
      first = result.current.actions.playSlot(store, record())
      result.current.actions.stop()
      await first
    })
    expect(await first).toBe(false)
    expect(device.audio[0].sources.every((source) => source.started === null)).toBe(true)
  })

  it('reports a browser without Web Audio', async () => {
    const device = fakeDevice()
    device.webAudio = false
    const { result } = renderAudition(device)
    await act(() => result.current.actions.playSample('x'))
    expect(result.current.state.error).toBe('audio.unavailable')
  })

  it('reports a card read failure, an unreadable file and an undecodable one', async () => {
    const { result } = renderAudition()
    const store = new MemoryCardStore([
      ['JUNK.wav', 'nope'],
      ['FLOAT.wav', makeWav({ formatTag: 3, bitsPerSample: 32, frames: 10 })],
    ])
    await act(() => result.current.actions.playSlot(store, record({ file: 'GONE.wav' })))
    expect(result.current.state.error).toBe('card.not-found')
    await act(() => result.current.actions.playSlot(store, record({ file: 'JUNK.wav' })))
    expect(result.current.state.error).toBe('wav.unreadable')
    // The fake context can't decode anything that isn't 16-bit PCM.
    await act(() => result.current.actions.playSlot(store, record({ file: 'FLOAT.wav' })))
    expect(result.current.state.error).toBe('audio.decode-failed')
  })

  it('closes its audio context on unmount', async () => {
    const { result, device, unmount } = renderAudition()
    const store = new MemoryCardStore([['KICK.wav', md7Wav(100)]])
    await act(() => result.current.actions.playSlot(store, record({ start: 0, end: 0 })))
    unmount()
    expect(device.audio[0].closed).toBe(true)
    expect(device.audio[0].sources[0].stopped).toBe(true)
  })
})
