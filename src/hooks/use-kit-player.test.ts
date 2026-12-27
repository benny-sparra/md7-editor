import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { KIT_FIRST_NOTE, KIT_KEYS, type SlotRecord } from '@/lib/card/types'
import { md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import type { KitPad } from './use-kit'
import { useKitPlayer } from './use-kit-player'

const record = (slot: number, file: string, extra: Partial<SlotRecord> = {}): SlotRecord => ({
  slot,
  file,
  start: 0,
  end: 0,
  sample_rate_hz: 48_000,
  channels: 1,
  frames: 4800,
  duration_ms: 100,
  pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
  ...extra,
})

/** A kit with a sample on each of the first `filled` keys, `K0.wav` and so on. */
function kit(filled: number, extra: Partial<SlotRecord> = {}): KitPad[] {
  return Array.from({ length: KIT_KEYS }, (_, key) => {
    const slot = key < filled ? record(258 + key, `K${key}.wav`, extra) : null
    return {
      key,
      note: KIT_FIRST_NOTE + key,
      black: false,
      slot: slot?.slot ?? null,
      record: slot,
      displayName: slot?.file ?? null,
    }
  })
}

const store = new MemoryCardStore(
  Array.from({ length: 6 }, (_, key) => [`K${key}.wav`, md7Wav(4800)] as [string, Uint8Array]),
)

function renderPlayer(pads: KitPad[], device: FakeDevice = fakeDevice(), ready = false) {
  const hook = renderHook(
    (props: { pads: KitPad[]; ready: boolean }) => useKitPlayer(store, props.pads, props.ready, {}),
    { wrapper: withDevice(device), initialProps: { pads, ready } },
  )
  return { device, ...hook }
}

/** Presses keys one after another, waiting for each to start a voice, so sources keep their order. */
async function press(
  result: { current: ReturnType<typeof useKitPlayer> },
  device: FakeDevice,
  ...keys: [key: number, velocity: number][]
) {
  for (const [key, velocity] of keys) {
    const before = device.audio[0]?.sources.length ?? 0
    act(() => result.current.actions.noteOn(key, velocity))
    await waitFor(() => expect(device.audio[0]?.sources.length).toBe(before + 1))
  }
}

describe('useKitPlayer', () => {
  it("plays a key's slot with its trim, tuning and velocity", async () => {
    const pads = kit(1, {
      start: 480,
      end: 2880,
      pitch: { mode: 'original', base_note: 72, fine_cents: 0 },
    })
    const { result, device } = renderPlayer(pads)
    await press(result, device, [0, 127])
    const [context] = device.audio
    const [source] = context.sources
    expect(context.state).toBe('running')
    expect(source.playbackRate.value).toBe(2)
    expect(source.started).toEqual([0, 0.01, 0.05])
    expect(source.connected).toBe(context.gains[0])
    expect(context.gains[0].gain.value).toBe(1)
    expect(context.gains[0].targets).toEqual([context.destination])

    await press(result, device, [0, 64])
    expect(context.gains[1].gain.value).toBeCloseTo(64 / 127)
  })

  it('leaves empty keys silent', () => {
    const { result, device } = renderPlayer(kit(1))
    act(() => result.current.actions.noteOn(5, 100))
    expect(device.audio).toHaveLength(0)
  })

  it('cuts a key when it is let go, as the MD-7 does', async () => {
    const { result, device } = renderPlayer(kit(2))
    await press(result, device, [0, 100], [1, 100])
    const [kick, snare] = device.audio[0].sources
    act(() => result.current.actions.noteOff(0))
    expect(kick.stopped).toBe(true)
    expect(snare.stopped).toBe(false)
  })

  it('cuts a key pressed again, but lets other keys ring', async () => {
    const { result, device } = renderPlayer(kit(2))
    await press(result, device, [0, 100], [1, 100])
    await press(result, device, [0, 100])
    const [first, other, again] = device.audio[0].sources
    expect(first.stopped).toBe(true)
    expect(other.stopped).toBe(false)
    expect(again.stopped).toBe(false)
  })

  it('plays four keys at once and cuts the oldest for a fifth', async () => {
    const { result, device } = renderPlayer(kit(5))
    await press(result, device, [0, 100], [1, 100], [2, 100], [3, 100])
    expect(device.audio[0].sources.map((source) => source.stopped)).toEqual([
      false,
      false,
      false,
      false,
    ])
    await press(result, device, [4, 100])
    expect(device.audio[0].sources.map((source) => source.stopped)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ])
  })

  it("doesn't play a key let go before its sample loaded", async () => {
    const { result, device } = renderPlayer(kit(2))
    await press(result, device, [1, 100])
    act(() => {
      result.current.actions.noteOn(0, 100)
      result.current.actions.noteOff(0)
    })
    await press(result, device, [1, 100])
    expect(device.audio[0].sources).toHaveLength(2)
  })

  it('cuts everything on stopAll', async () => {
    const { result, device } = renderPlayer(kit(3))
    await press(result, device, [0, 100], [1, 100], [2, 100])
    act(() => result.current.actions.stopAll())
    expect(device.audio[0].sources.every((source) => source.stopped)).toBe(true)
  })

  it('decodes the kit ahead once ready', async () => {
    const device = fakeDevice()
    const reads: string[] = []
    const read = store.read.bind(store)
    store.read = (path) => {
      reads.push(path)
      return read(path)
    }
    try {
      const { rerender } = renderPlayer(kit(3), device)
      expect(reads).toEqual([])
      rerender({ pads: kit(3), ready: true })
      await waitFor(() => expect(reads).toEqual(['K0.wav', 'K1.wav', 'K2.wav']))
    } finally {
      store.read = read
    }
  })

  it('reports a file it cannot play', async () => {
    const pads = kit(0)
    pads[0] = { ...pads[0], slot: 258, record: record(258, 'GONE.wav') }
    const { result } = renderPlayer(pads)
    act(() => result.current.actions.noteOn(0, 100))
    await waitFor(() => expect(result.current.error).not.toBeNull())
  })

  it('reports no Web Audio', async () => {
    const device = fakeDevice()
    device.webAudio = false
    const { result } = renderPlayer(kit(1), device)
    act(() => result.current.actions.noteOn(0, 100))
    await waitFor(() => expect(result.current.error).toBe('audio.unavailable'))
  })
})

describe("useKitPlayer's decoded samples", () => {
  /** Library samples by id, told apart by their length in frames. */
  const library: Record<string, Uint8Array> = {
    kick: md7Wav(100),
    snare: md7Wav(200),
    hat: md7Wav(300),
  }

  /** A player over a Set, which reads a path's audio from the sample `files` binds it to. */
  function renderSet(initial: Record<string, string>) {
    let files = initial
    const reads: string[] = []
    const source = {
      read: (path: string) => {
        const id = files[path.toLowerCase()]
        reads.push(id)
        const bytes = library[id]
        return bytes ? Promise.resolve(bytes) : Promise.reject(new Error('gone'))
      },
    }
    const device = fakeDevice()
    const current = () => ({ files, pads: kit(Object.keys(files).length) })
    const hook = renderHook(
      (props: { files: Record<string, string>; pads: KitPad[] }) =>
        useKitPlayer(source, props.pads, true, props.files),
      { wrapper: withDevice(device), initialProps: current() },
    )
    /** An edit or a switch of Set: `pads` is always rebuilt, as `useKit` rebuilds it. */
    const change = async (next: Record<string, string>) => {
      files = next
      reads.length = 0
      await act(async () => hook.rerender(current()))
    }
    /** The length of what a key plays. */
    const heard = async (key: number) => {
      await press(hook.result, device, [key, 100])
      return device.audio[0].sources.at(-1)?.buffer?.length
    }
    return { ...hook, reads, change, heard }
  }

  const two = { 'k0.wav': 'kick', 'k1.wav': 'snare' }

  it('reads nothing after an edit that changes no audio', async () => {
    const { reads, change } = renderSet(two)
    await waitFor(() => expect(reads).toEqual(['kick', 'snare']))
    await change({ ...two })
    expect(reads).toEqual([])
  })

  it('reads only the sample a pad was given', async () => {
    const { reads, change } = renderSet(two)
    await change({ ...two, 'k2.wav': 'hat' })
    expect(reads).toEqual(['hat'])
  })

  it('plays the new audio when a path is bound to another sample', async () => {
    const { change, heard } = renderSet(two)
    expect(await heard(0)).toBe(100)
    await change({ ...two, 'k0.wav': 'hat' })
    expect(await heard(0)).toBe(300)
  })

  it("plays nothing of the old Set's after switching", async () => {
    const { reads, change, heard } = renderSet(two)
    expect(await heard(1)).toBe(200)
    await change({ 'k0.wav': 'snare', 'k1.wav': 'hat' })
    expect(reads).toEqual(['hat'])
    expect(await heard(0)).toBe(200)
    expect(await heard(1)).toBe(300)
  })

  it('drops a sample no pad uses', async () => {
    const { reads, change } = renderSet(two)
    await change({ 'k0.wav': 'kick' })
    await change(two)
    expect(reads).toEqual(['snare'])
  })

  it('tries a failed load again', async () => {
    const { result, reads } = renderSet({ 'k0.wav': 'gone' })
    await waitFor(() => expect(reads).toHaveLength(1))
    await act(async () => result.current.actions.noteOn(0, 100))
    await waitFor(() => expect(reads).toHaveLength(2))
  })
})
