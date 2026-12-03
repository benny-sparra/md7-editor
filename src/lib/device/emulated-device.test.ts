import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useCard } from '@/hooks/use-card'
import { useMonitor } from '@/hooks/use-monitor'
import { useSet } from '@/hooks/use-set'
import { useSets } from '@/hooks/use-sets'
import { useSlots } from '@/hooks/use-slots'
import {
  MemoryPatchMetaStore,
  MemorySampleFavouriteStore,
  MemorySnapshotStore,
  withDevice,
} from '@/hooks/test/fake-device'
import { FakeDirectoryHandle, FakeFileSystem } from '@/lib/card/adapters/test/fake-fs-handle'
import { MANIFEST_PATH } from '@/lib/card/types'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { typicalCard } from '@/test/fixtures/cards'
import { DEMO_CARD_FOLDER, createEmulatedDevice } from './emulated-device'

function emulator() {
  const fs = new FakeFileSystem([], { name: 'opfs' })
  const device = createEmulatedDevice({
    opfsRoot: fs.root,
    overrides: {
      library: new MemorySampleLibrary(),
      patchMeta: new MemoryPatchMetaStore(),
      sampleFavourites: new MemorySampleFavouriteStore(),
      snapshots: new MemorySnapshotStore(),
      createAudioContext: () => null,
    },
  })
  return { fs, device }
}

describe('createEmulatedDevice', () => {
  it('opens a demo card in OPFS, seeded from typicalCard() the first time', async () => {
    const { fs, device } = emulator()
    expect(device.kind).toBe('emulated')
    expect(device.cardSupport.picker).toBe(true)
    const card = await device.openCard()
    expect(card?.label).toBe(DEMO_CARD_FOLDER)
    expect(fs.peek(`${DEMO_CARD_FOLDER}/${MANIFEST_PATH}`)).toBe(String(typicalCard().files[0][1]))

    // Later opens keep what is on the card.
    await card?.write(MANIFEST_PATH, 'edited')
    const again = await device.openCard()
    expect(new TextDecoder().decode(await again?.read(MANIFEST_PATH))).toBe('edited')
    expect(fs.root.children.get(DEMO_CARD_FOLDER)).toBeInstanceOf(FakeDirectoryHandle)
  })

  it('keeps its Sets in memory, seeded with one imported from the demo card', async () => {
    const { device } = emulator()
    const sets = await device.sets.list()
    expect(sets).toHaveLength(1)
    const [set] = sets
    expect(set).toMatchObject({
      name: DEMO_CARD_FOLDER,
      origin: { kind: 'card', cardLabel: DEMO_CARD_FOLDER },
      applied: { cardLabel: DEMO_CARD_FOLDER },
    })
    expect(set.info.slots).toHaveLength(9)
    expect(Object.keys(set.files)).toHaveLength(9)
    expect(await device.library.list()).toHaveLength(9)
  })

  it('offers one virtual MD-7 on its MIDI access', async () => {
    const { device } = emulator()
    const midi = await device.requestMidi()
    expect(midi.inputs()).toEqual([device.emulator?.md7.input])
  })

  it('uses the browser workspace stores unless overridden', () => {
    const device = createEmulatedDevice()
    expect(device.library.constructor.name).toBe('OpfsIdbSampleLibrary')
    expect(device.patchMeta.constructor.name).toBe('IdbPatchMetaStore')
    expect(device.sampleFavourites.constructor.name).toBe('IdbSampleFavouriteStore')
    expect(device.snapshots.constructor.name).toBe('IdbCardSnapshotStore')
  })

  it('drives the hooks: the demo card opens and a key press reaches useMonitor', async () => {
    const { device } = emulator()
    const { result } = renderHook(
      () => {
        const sets = useSets()
        const set = useSet(sets)
        const card = useCard(sets.actions)
        return { card, set, slots: useSlots(set), monitor: useMonitor() }
      },
      { wrapper: withDevice(device) },
    )
    await act(() => result.current.card.actions.open())
    await waitFor(() => expect(result.current.card.state.probing).toBe(0))
    expect(result.current.card.state).toMatchObject({ status: 'ready', label: DEMO_CARD_FOLDER })
    // The demo card's Set was seeded and matches the card, so it is active.
    await waitFor(() => expect(result.current.set.state.status).toBe('ready'))
    expect(result.current.card.state.matchedSetId).toBe(result.current.set.state.id)
    expect(result.current.slots.state.rows.filter((row) => row.record)).toHaveLength(9)
    expect(result.current.card.state.issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(result.current.set.state.issues.filter((i) => i.severity === 'error')).toEqual([])

    await waitFor(() => expect(result.current.monitor.state.connection).toBe('connected'))
    act(() => device.emulator?.md7.press(67, 80))
    expect(result.current.monitor.state.monitor).toMatchObject({
      heldNotes: [67],
      lastVelocity: 80,
      channel: 1,
    })
  })
})
