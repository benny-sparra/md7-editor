import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import type { SlotNumber, SlotRecord } from '@/lib/card/types'
import type { EditOp } from '@/lib/wav/types'
import { readWavInfo } from '@/lib/wav/read'
import { typicalCard } from '@/test/fixtures/cards'
import { makeWav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice } from './test/fake-device'
import { useCard } from './use-card'
import { useSampleEdit } from './use-sample-edit'
import { useSlots } from './use-slots'

const CONGA = 'kits/perc/CONGA_HI.wav'
const NO_RECORD: SlotRecord = {
  slot: 258,
  file: '',
  start: 0,
  end: 0,
  sample_rate_hz: 48_000,
  channels: 1,
  frames: 0,
  duration_ms: 0,
  pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
}
/** Slot 263 plays the conga, tuned down a fourth and 12 cents flat. */
const SLOT = 263

async function renderEditor(files = typicalCard().files) {
  const device = fakeDevice()
  const store = new MemoryCardStore(files)
  device.card = store
  let editing: SlotNumber = SLOT
  const hook = renderHook(
    () => {
      const card = useCard()
      const slots = useSlots(card)
      // The app opens the editor on a loaded slot; before the card opens, use an empty one.
      const record = card.state.info.slots.find((item) => item.slot === editing) ?? NO_RECORD
      const edit = useSampleEdit(card, record, slots.actions)
      return { card, slots, edit }
    },
    { wrapper: withDevice(device) },
  )
  await act(() => hook.result.current.card.actions.open())
  await waitFor(() => expect(hook.result.current.card.state.probing).toBe(0))
  const ready = async () =>
    waitFor(() => expect(hook.result.current.edit.state.status).not.toBe('loading'))
  await ready()
  const select = async (slot: SlotNumber) => {
    editing = slot
    hook.rerender()
    await ready()
  }
  return { device, store, ...hook, ready, select }
}

const fadeOut = (start: number, end: number): EditOp => ({
  kind: 'fade',
  range: { start, end },
  direction: 'out',
  curve: 'linear',
})

describe('useSampleEdit', () => {
  it('loads the slot audio and applies, undoes and redoes edits', async () => {
    const { result } = await renderEditor()
    const { state } = result.current.edit
    expect(state).toMatchObject({ status: 'ready', sourceName: 'CONGA_HI', dirty: false })
    const frames = state.frames
    expect(frames).toBeGreaterThan(100)

    act(() => {
      expect(
        result.current.edit.actions.apply({ kind: 'delete', range: { start: 0, end: 10 } }),
      ).toBeNull()
    })
    expect(result.current.edit.state).toMatchObject({ frames: frames - 10, dirty: true })
    act(() => result.current.edit.actions.undo())
    expect(result.current.edit.state).toMatchObject({ frames, dirty: false, canRedo: true })
    act(() => result.current.edit.actions.redo())
    expect(result.current.edit.state.frames).toBe(frames - 10)
    act(() => result.current.edit.actions.discard())
    expect(result.current.edit.state).toMatchObject({ frames, edits: [], canRedo: false })
  })

  it('refuses an edit outside the audio', async () => {
    const { result } = await renderEditor()
    let issue: string | null = null
    act(() => {
      issue = result.current.edit.actions.apply({ kind: 'crop', range: { start: 0, end: 1e9 } })
    })
    expect(issue).toBe('edit.range-outside')
    expect(result.current.edit.state.edits).toEqual([])
  })

  it('reports a file it cannot edit', async () => {
    const files = typicalCard().files.map(([path, bytes]) =>
      path === CONGA
        ? ([path, makeWav({ bitsPerSample: 24, frames: 100 })] as const)
        : [path, bytes],
    ) as ReturnType<typeof typicalCard>['files']
    const { result } = await renderEditor(files)
    expect(result.current.edit.state.status).toBe('unsupported')
  })

  it('saves a new file, keeping the pitch, mapping the trim and leaving the old file', async () => {
    const { result, store, device } = await renderEditor()
    const before = await store.read(CONGA)
    act(() => result.current.slots.actions.trim(SLOT, 100, 0))
    act(() => {
      result.current.edit.actions.apply({ kind: 'delete', range: { start: 0, end: 40 } })
    })
    let saved: Awaited<ReturnType<typeof result.current.edit.actions.save>> = null
    await act(async () => {
      saved = await result.current.edit.actions.save([SLOT])
    })
    expect(saved).toEqual({ path: 'kits/perc/CONGA_HI-edit.wav', trimReset: [] })

    const record = result.current.card.state.info.slots.find((item) => item.slot === SLOT)
    expect(record).toMatchObject({
      file: 'kits/perc/CONGA_HI-edit.wav',
      start: 60,
      end: 0,
      pitch: { base_note: 55, fine_cents: -12 },
    })
    expect(await store.read(CONGA)).toEqual(before)
    const written = readWavInfo(await store.read('kits/perc/CONGA_HI-edit.wav'))
    expect(written.status === 'ok' && written.info.frames).toBe(record!.frames)

    const [sample] = await device.library.list()
    expect(sample).toMatchObject({
      name: 'CONGA_HI-edit',
      derivedFrom: { name: 'CONGA_HI', edits: [{ kind: 'delete', range: { start: 0, end: 40 } }] },
    })
    expect(await device.library.readOriginal(sample.id)).toEqual(before)
  })

  it('points only the chosen slots at the edit', async () => {
    const { result } = await renderEditor()
    await act(() => result.current.slots.actions.assign(280, CONGA))
    await act(() => result.current.slots.actions.assign(281, CONGA))
    act(() => {
      result.current.edit.actions.apply({ kind: 'reverse' })
    })
    await act(() => result.current.edit.actions.save([SLOT, 281]))
    const fileOf = (slot: number) =>
      result.current.card.state.info.slots.find((item) => item.slot === slot)?.file
    expect(fileOf(SLOT)).toBe('kits/perc/CONGA_HI-edit.wav')
    expect(fileOf(280)).toBe(CONGA)
    expect(fileOf(281)).toBe('kits/perc/CONGA_HI-edit.wav')
  })

  it('resets a trim that no audio is left in, and says so', async () => {
    const { result } = await renderEditor()
    act(() => result.current.slots.actions.trim(SLOT, 0, 50))
    act(() => {
      result.current.edit.actions.apply({ kind: 'delete', range: { start: 0, end: 50 } })
    })
    let saved: Awaited<ReturnType<typeof result.current.edit.actions.save>> = null
    await act(async () => {
      saved = await result.current.edit.actions.save([SLOT])
    })
    expect(saved).toMatchObject({ trimReset: [SLOT] })
    expect(result.current.card.state.info.slots.find((item) => item.slot === SLOT)).toMatchObject({
      start: 0,
      end: 0,
    })
  })

  it('reopens a saved edit with its history, so undo goes back past the save', async () => {
    const { result, select } = await renderEditor()
    const frames = result.current.edit.state.frames
    act(() => {
      result.current.edit.actions.apply(fadeOut(frames - 100, frames))
    })
    await act(() => result.current.edit.actions.save([SLOT]))
    // The slot now plays the edit; open the editor on it again.
    await select(SLOT)
    await waitFor(() => expect(result.current.edit.state.edits).toHaveLength(1))
    expect(result.current.edit.state).toMatchObject({
      sourceName: 'CONGA_HI',
      savedCount: 1,
      dirty: false,
      canUndo: true,
    })
    act(() => result.current.edit.actions.undo())
    expect(result.current.edit.state).toMatchObject({ edits: [], dirty: true })

    // Saving from before the earlier edit starts again from the original audio.
    act(() => result.current.slots.actions.trim(SLOT, 10, 0))
    let saved: Awaited<ReturnType<typeof result.current.edit.actions.save>> = null
    await act(async () => {
      saved = await result.current.edit.actions.save([SLOT])
    })
    expect(saved).toEqual({ path: 'kits/perc/CONGA_HI-edit_2.wav', trimReset: [SLOT] })
  })
})
