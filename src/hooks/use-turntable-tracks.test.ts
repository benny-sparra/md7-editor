import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { readWavInfo } from '@/lib/wav/read'
import { md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { useCard } from './use-card'
import { useTurntableTracks } from './use-turntable-tracks'

async function addSample(device: FakeDevice, name: string) {
  const bytes = md7Wav(4800)
  const result = readWavInfo(bytes)
  if (result.status !== 'ok') throw new Error('bad fixture')
  return device.library.add({
    name,
    fileName: `${name}.wav`,
    original: bytes,
    originalInfo: result.info,
    md7: bytes,
    md7Info: result.info,
  })
}

function renderTracks(device: FakeDevice) {
  return renderHook(
    () => {
      const card = useCard()
      return { card, tracks: useTurntableTracks(card) }
    },
    { wrapper: withDevice(device) },
  )
}

describe('useTurntableTracks', () => {
  it('copies Library samples to the card root and lists them on the card', async () => {
    const store = new MemoryCardStore([['load_info.json', '{"slots":[],"kit":[]}']])
    const device = fakeDevice({ card: store })
    const groove = await addSample(device, 'Groove')
    const { result } = renderTracks(device)
    expect(result.current.tracks.state.card).toBe('closed')

    await act(() => result.current.card.actions.open())
    expect(result.current.tracks.state.card).toBe('ready')

    let written: string[] = []
    await act(async () => {
      written = await result.current.tracks.actions.send([{ id: groove.id, name: groove.name }])
    })
    expect(written).toEqual([groove.id])
    expect(await store.read('Groove.wav')).toEqual(await device.library.readMd7(groove.id))
    expect(result.current.tracks.state.result).toEqual({ written: 1, left: 0 })
    expect(result.current.card.state.entries.map((entry) => entry.path)).toContain('Groove.wav')
  })

  it('reports a failure in words the UI can show', async () => {
    const store = new MemoryCardStore([['load_info.json', '{"slots":[],"kit":[]}']])
    const device = fakeDevice({ card: store })
    const { result } = renderTracks(device)
    await act(() => result.current.card.actions.open())

    await act(async () => {
      await result.current.tracks.actions.send([{ id: 'gone', name: 'Gone' }])
    })
    expect(result.current.tracks.state.error).toBe('workspace.not-found')
    expect(await store.exists('Gone.wav')).toBe(false)
  })

  it('says a read-only card can’t take tracks', async () => {
    const device = fakeDevice({ card: new MemoryCardStore([], { writable: false }) })
    const { result } = renderTracks(device)
    await act(() => result.current.card.actions.open())
    expect(result.current.tracks.state.card).toBe('read-only')
  })
})
