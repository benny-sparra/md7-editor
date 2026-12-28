import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import type { SlotNumber, SlotRecord } from '@/lib/card/types'
import type { EditOp } from '@/lib/wav/types'
import { readWavInfo } from '@/lib/wav/read'
import { typicalCard } from '@/test/fixtures/cards'
import { makeWav, md7Wav } from '@/test/fixtures/wav'
import type { LibrarySample } from '@/lib/workspace/types'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { renderWithSet, setFromCard } from './test/set-harness'
import { useLibrarySampleEdit, useSampleEdit } from './use-sample-edit'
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
  await setFromCard(device, { name: 'typical', files })
  let editing: SlotNumber = SLOT
  const hook = await renderWithSet(device, (set) => {
    const slots = useSlots(set)
    // The app opens the editor on a loaded slot; before the Set loads, use an empty one.
    const record = set.state.info.slots.find((item) => item.slot === editing) ?? NO_RECORD
    const edit = useSampleEdit(set, record, slots.actions)
    return { slots, edit }
  })
  /** A card path's audio, from the Library sample the Set binds it to. */
  const read = (path: string) => hook.result.current.set.state.source.read(path)
  const ready = async () =>
    waitFor(() => expect(hook.result.current.edit.state.status).not.toBe('loading'))
  await ready()
  const select = async (slot: SlotNumber) => {
    editing = slot
    hook.rerender()
    await ready()
  }
  return { device, read, ...hook, ready, select }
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

  it('saves a new sample, keeping the pitch, mapping the trim and leaving the old one', async () => {
    const { result, read, device } = await renderEditor()
    const before = await read(CONGA)
    act(() => result.current.slots.actions.trim(SLOT, 100, 0))
    act(() => {
      result.current.edit.actions.apply({ kind: 'delete', range: { start: 0, end: 40 } })
    })
    let saved: Awaited<ReturnType<typeof result.current.edit.actions.save>> = null
    await act(async () => {
      saved = await result.current.edit.actions.save([SLOT])
    })
    expect(saved).toEqual({ path: 'kits/perc/CONGA_HI-edit.wav', trimReset: [] })

    const record = result.current.set.state.info.slots.find((item) => item.slot === SLOT)
    expect(record).toMatchObject({
      file: 'kits/perc/CONGA_HI-edit.wav',
      start: 60,
      end: 0,
      pitch: { base_note: 55, fine_cents: -12 },
    })
    expect(await read(CONGA)).toEqual(before)
    const written = readWavInfo(await read('kits/perc/CONGA_HI-edit.wav'))
    expect(written.status === 'ok' && written.info.frames).toBe(record!.frames)

    const sample = await device.library.get(
      result.current.set.state.files['kits/perc/conga_hi-edit.wav'],
    )
    expect(sample).toMatchObject({
      name: 'CONGA_HI-edit',
      derivedFrom: { name: 'CONGA_HI', edits: [{ kind: 'delete', range: { start: 0, end: 40 } }] },
    })
    expect(await device.library.readOriginal(sample!.id)).toEqual(before)
  })

  it('gives the saved edit the tags, tempo and key of the sample it was made from', async () => {
    const { result, device } = await renderEditor()
    const congaId = result.current.set.state.files[CONGA.toLowerCase()]
    await device.library.update(congaId, {
      tags: ['perc', 'Bright'],
      music: { key: { tonic: 7 }, oneShot: true },
    })
    act(() => {
      result.current.edit.actions.apply({ kind: 'delete', range: { start: 0, end: 40 } })
    })
    await act(async () => {
      await result.current.edit.actions.save([SLOT])
    })
    const edited = await device.library.get(
      result.current.set.state.files['kits/perc/conga_hi-edit.wav'],
    )
    expect(edited?.tags).toEqual(['perc', 'Bright'])
    expect(edited?.music).toEqual({ key: { tonic: 7 }, oneShot: true })
    expect((await device.library.get(congaId))?.tags).toEqual(['perc', 'Bright'])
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
      result.current.set.state.info.slots.find((item) => item.slot === slot)?.file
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
    expect(result.current.set.state.info.slots.find((item) => item.slot === SLOT)).toMatchObject({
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

async function addSample(device: FakeDevice, name: string, tags: string[] = []) {
  const bytes = md7Wav(4800)
  const header = readWavInfo(bytes, bytes.length)
  if (header.status !== 'ok') throw new Error('bad fixture')
  return device.library.add({
    name,
    fileName: `${name}.wav`,
    original: bytes,
    originalInfo: header.info,
    md7: bytes,
    md7Info: header.info,
    tags,
  })
}

async function renderLibraryEditor(device: FakeDevice, first: LibrarySample) {
  const hook = renderHook(({ sample }) => useLibrarySampleEdit(sample), {
    initialProps: { sample: first },
    wrapper: withDevice(device),
  })
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'))
  return hook
}

describe('useLibrarySampleEdit', () => {
  it('saves the edit as a new sample with the same tags, leaving the old one', async () => {
    const device = fakeDevice()
    const added = await addSample(device, 'Kick', ['drums'])
    // The edit may leave less than a loop, so its length decides that.
    const kick = await device.library.update(added.id, { music: { bpm: 90, oneShot: false } })
    const before = await device.library.readMd7(kick.id)
    const { result } = await renderLibraryEditor(device, kick)
    expect(result.current.state).toMatchObject({ sourceName: 'Kick', frames: 4800, dirty: false })

    act(() => {
      result.current.actions.apply({ kind: 'delete', range: { start: 0, end: 800 } })
    })
    let saved: LibrarySample | null = null
    await act(async () => {
      saved = await result.current.actions.save()
    })
    expect(saved).toMatchObject({
      name: 'Kick-edit',
      tags: ['drums'],
      music: { bpm: 90 },
      md7: { info: { frames: 4000 } },
      derivedFrom: { name: 'Kick', edits: [{ kind: 'delete', range: { start: 0, end: 800 } }] },
    })
    expect(await device.library.readMd7(kick.id)).toEqual(before)
    expect((await device.library.list()).map((sample) => sample.name).sort()).toEqual([
      'Kick',
      'Kick-edit',
    ])
  })

  it('gives a second edit its own name and reopens an edit with its history', async () => {
    const device = fakeDevice()
    const kick = await addSample(device, 'Kick')
    const { result, rerender } = await renderLibraryEditor(device, kick)
    act(() => {
      result.current.actions.apply(fadeOut(4000, 4800))
    })
    let first: LibrarySample | null = null
    await act(async () => {
      first = await result.current.actions.save()
    })
    act(() => {
      result.current.actions.apply({ kind: 'delete', range: { start: 0, end: 10 } })
    })
    let second: LibrarySample | null = null
    await act(async () => {
      second = await result.current.actions.save()
    })
    expect(second).toMatchObject({ name: 'Kick-edit_2' })

    rerender({ sample: first! })
    await waitFor(() => expect(result.current.state.savedCount).toBe(1))
    expect(result.current.state).toMatchObject({ sourceName: 'Kick', dirty: false, canUndo: true })
    act(() => result.current.actions.undo())
    expect(result.current.state).toMatchObject({ edits: [], frames: 4800, dirty: true })
  })
})
