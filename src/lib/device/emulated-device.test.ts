import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useCard } from '@/hooks/use-card'
import { useMonitor } from '@/hooks/use-monitor'
import { useSet } from '@/hooks/use-set'
import { useSets } from '@/hooks/use-sets'
import { useSlots } from '@/hooks/use-slots'
import {
  MemoryLibraryFavouriteStore,
  MemoryMyPatchStore,
  MemoryPatchMetaStore,
  MemorySampleFavouriteStore,
  MemorySnapshotStore,
  withDevice,
} from '@/hooks/test/fake-device'
import {
  FakeDirectoryHandle,
  FakeFileHandle,
  FakeFileSystem,
} from '@/lib/card/adapters/test/fake-fs-handle'
import { CardStoreError } from '@/lib/card/card-store'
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
      libraryFavourites: new MemoryLibraryFavouriteStore(),
      myPatches: new MemoryMyPatchStore(),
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

  it('writes the demo card once when the app opens it while the Set is being seeded', async () => {
    const writes = vi.spyOn(FakeFileHandle.prototype, 'createWritable')
    try {
      const { device } = emulator()
      // The app opens the demo card on arrival, before the seed has written it. Two writers both
      // saw the folder empty and rewrote the same files, and in Chromium the seed's read of a file
      // the other was closing failed with NotFoundError, leaving no Set.
      const [card, sets] = await Promise.all([device.openCard(), device.sets.list()])
      expect(writes).toHaveBeenCalledTimes(typicalCard().files.length)
      expect(card?.label).toBe(DEMO_CARD_FOLDER)
      expect(sets).toHaveLength(1)
    } finally {
      writes.mockRestore()
    }
  })

  it('reports a failed seed from list, still saves Sets, and tries the seed again', async () => {
    const { fs, device } = emulator()
    fs.fail('createWritable', 'NotReadableError')
    await expect(device.sets.list()).rejects.toBeInstanceOf(CardStoreError)
    await expect(device.openCard()).rejects.toBeInstanceOf(CardStoreError)

    fs.clearFailures()
    const sets = await device.sets.list()
    expect(sets).toHaveLength(1)
    expect(await device.openCard()).not.toBeNull()
  })

  it('shows a failed seed as a load error in useSets', async () => {
    const { fs, device } = emulator()
    fs.fail('createWritable', 'NotReadableError')
    const { result } = renderHook(() => useSets(), { wrapper: withDevice(device) })
    // The seed is tried twice before list() fails, which can take past `waitFor`'s 1 s default
    // when the full suite shares the CPU.
    await waitFor(() => expect(result.current.state.status).toBe('ready'), { timeout: 5_000 })
    expect(result.current.state.error).toMatchObject({ action: 'load' })
    expect(result.current.state.sets).toEqual([])

    // A new Set still saves.
    fs.clearFailures()
    let id: string | null = null
    await act(async () => {
      id = await result.current.actions.create('Mine')
    })
    expect(id).not.toBeNull()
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
    expect(device.libraryFavourites.constructor.name).toBe('IdbLibraryFavouriteStore')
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
