import { act, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { assignSlot } from '@/lib/card/model'
import { KIT_EMPTY, type SlotNumber } from '@/lib/card/types'
import { decodePcm16, renderEdits } from '@/lib/wav/edit'
import { readWavInfo } from '@/lib/wav/read'
import { MAX_PIECES } from '@/lib/wav/slice'
import type { LibrarySample } from '@/lib/workspace/types'
import { breakbeatHits } from '@/test/fixtures/drums'
import { typicalCard } from '@/test/fixtures/cards'
import { fakeDevice } from './test/fake-device'
import { renderWithSet, setFromCard } from './test/set-harness'
import { useLoopSlicer } from './use-loop-slicer'
import { usePlaceOnKit } from './use-place-on-kit'
import { useSlots } from './use-slots'

async function renderSlicer(
  options: { snap?: boolean; samplesFull?: boolean; tags?: string[] } = {},
) {
  const device = fakeDevice()
  const record = await setFromCard(device, typicalCard())
  if (options.samplesFull) {
    // 32 files in slots from samples/, the most the device lists in one folder.
    const kick = (await device.library.list()).find((item) => item.name === 'KICK')!
    const files = { ...record.files }
    let info = record.info
    for (let n = 0; n < 32; n++) {
      const path = `samples/s${n}.wav`
      files[path] = kick.id
      info = assignSlot(info, 300 + n, path, kick.md7.info)
    }
    await device.sets.put({ ...record, files, info })
  }
  let loop = (await device.library.list()).find((item) => item.name === 'BREAK_96')!
  if (options.tags) loop = await device.library.update(loop.id, { tags: options.tags })
  const hook = await renderWithSet(device, (set) => {
    const slots = useSlots(set)
    const slicer = useLoopSlicer(loop, set, slots.actions, options)
    return { slots, slicer }
  })
  await waitFor(() => expect(hook.result.current.slicer.state.status).toBe('ready'))
  return { device, loop, ...hook }
}

const audioOf = (bytes: Uint8Array) => {
  const header = readWavInfo(bytes, bytes.length)
  if (header.status !== 'ok') throw new Error('unreadable')
  return decodePcm16(bytes, header.info)!
}

describe('useLoopSlicer', () => {
  it('finds the hits, one piece per key at most, starting at the loop start', async () => {
    const { result } = await renderSlicer({ snap: false })
    const { state } = result.current.slicer
    expect(state.found).toBeGreaterThan(MAX_PIECES)
    expect(state.points).toHaveLength(MAX_PIECES)
    expect(state.points[0]).toBe(0)
    expect(state.pieces.at(-1)?.end).toBe(state.frames)
    expect(state.placement).toMatchObject({ keys: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] })
    // Every point is a real hit of the breakbeat.
    const hits = breakbeatHits(['kick', 'snare', 'closedHat', 'openHat', 'shaker'])
    for (const point of state.points) {
      expect(Math.min(...hits.map((hit) => Math.abs(hit - point)))).toBeLessThan(200)
    }
  })

  it('re-detects at a new sensitivity', async () => {
    const { result } = await renderSlicer()
    act(() => result.current.slicer.actions.setSensitivity(0))
    expect(result.current.slicer.state.points.length).toBeLessThan(MAX_PIECES)
    expect(result.current.slicer.state.sensitivity).toBe(0)
  })

  it('moves, adds, splits and joins points, and refuses what would break the rules', async () => {
    const { result } = await renderSlicer({ snap: false })
    const { actions } = result.current.slicer
    act(() => actions.setSensitivity(25))
    const before = [...result.current.slicer.state.points]
    expect(before.length).toBeGreaterThanOrEqual(2)

    act(() => result.current.slicer.actions.move(1, before[1] - 1_000))
    expect(result.current.slicer.state.points[1]).toBe(before[1] - 1_000)

    let issue: string | null | number = null
    act(() => {
      issue = result.current.slicer.actions.add(result.current.slicer.state.points[1] + 10)
    })
    expect(issue).toBe('slice.too-close')

    act(() => {
      issue = result.current.slicer.actions.split(0)
    })
    expect(issue).toBe(1)
    expect(result.current.slicer.state.points).toHaveLength(before.length + 1)

    act(() => {
      issue = result.current.slicer.actions.remove(1)
    })
    expect(issue).toBeNull()
    expect(result.current.slicer.state.points).toHaveLength(before.length)
  })

  it('snaps points to zero crossings when snap is on', async () => {
    const { result } = await renderSlicer({ snap: true })
    const { channels, points } = result.current.slicer.state
    const mono = (frame: number) => channels.reduce((sum, channel) => sum + channel[frame], 0)
    for (const point of points.slice(1)) {
      expect(mono(point) === 0 || mono(point - 1) * mono(point) < 0).toBe(true)
    }
  })

  it('makes each piece a Library crop of the loop and puts them on keys from C4', async () => {
    const { result, device, loop } = await renderSlicer({ tags: ['Breaks', 'loop'] })
    const { pieces } = result.current.slicer.state
    let outcome: Awaited<ReturnType<typeof result.current.slicer.actions.make>> = null
    await act(async () => {
      outcome = await result.current.slicer.actions.make()
    })
    expect(outcome).toMatchObject({ complete: true })
    const placed = (outcome as unknown as { placed: { sampleId: string; slot: SlotNumber }[] })
      .placed
    expect(placed).toHaveLength(pieces.length)

    const loopAudio = audioOf(await device.library.readMd7(loop.id))
    for (const [index, item] of placed.entries()) {
      const sample = (await device.library.get(item.sampleId)) as LibrarySample
      expect(sample.name).toBe(`BREAK_96-${String(index + 1).padStart(2, '0')}`)
      expect(sample.derivedFrom).toEqual({
        name: 'BREAK_96',
        edits: [{ kind: 'crop', range: pieces[index] }],
      })
      // The loop's tags and its name, so the pieces can be found, or filtered out, together.
      expect(sample.tags).toEqual(['Breaks', 'loop', 'BREAK_96'])
      // The original plus the crop gives the piece exactly.
      const original = audioOf(await device.library.readOriginal(sample.id))
      const piece = audioOf(await device.library.readMd7(sample.id))
      expect(renderEdits(original, sample.derivedFrom!.edits)).toEqual(piece)
      expect(original).toEqual(loopAudio)
    }

    await waitFor(() => {
      const { info } = result.current.set.state
      expect(info.kit.slice(0, placed.length)).toEqual(placed.map((item) => item.slot))
    })
    const { info } = result.current.set.state
    for (const item of placed) {
      const record = info.slots.find((slot) => slot.slot === item.slot)!
      expect(record.file).toMatch(/^samples\/BREAK_96\/BREAK_96-\d\d\.wav$/)
      expect(record).toMatchObject({ start: 0, end: 0 })
    }
  })
})

describe('useLoopSlicer with samples/ full', () => {
  it('puts the pieces in samples-2/ and still on keys from C4', async () => {
    const { result } = await renderSlicer({ samplesFull: true })
    const { pieces } = result.current.slicer.state
    let outcome: Awaited<ReturnType<typeof result.current.slicer.actions.make>> = null
    await act(async () => {
      outcome = await result.current.slicer.actions.make()
    })
    expect(outcome).toMatchObject({ complete: true })
    const placed = (outcome as unknown as { placed: { slot: SlotNumber; key: number }[] }).placed
    expect(placed.map((item) => item.key)).toEqual(pieces.map((_, index) => index))
    await waitFor(() => {
      const { info } = result.current.set.state
      expect(info.kit.slice(0, placed.length)).toEqual(placed.map((item) => item.slot))
    })
    const { info, paths } = result.current.set.state
    for (const item of placed) {
      const record = info.slots.find((slot) => slot.slot === item.slot)!
      expect(record.file).toMatch(/^samples-2\/BREAK_96\/BREAK_96-\d\d\.wav$/)
    }
    // samples/ itself gained no entry.
    expect(paths.filter((path) => /^samples\/[^/]+$/i.test(path))).toHaveLength(32)
  })
})

describe('usePlaceOnKit', () => {
  it('places nothing when there are not enough keys, and leaves keys above alone', async () => {
    const device = fakeDevice()
    await setFromCard(device, typicalCard())
    const ids = (await device.library.list()).map((sample) => sample.id)
    const { result } = await renderWithSet(device, (set) => {
      const slots = useSlots(set)
      return { place: usePlaceOnKit(set, slots.actions) }
    })
    const kitBefore = [...result.current.set.state.info.kit]
    let outcome: unknown
    await act(async () => {
      outcome = await result.current.place(ids.slice(0, 3), { firstKey: 11 })
    })
    expect(outcome).toBe('kit.not-enough-keys')
    expect(result.current.set.state.info.kit).toEqual(kitBefore)

    await act(async () => {
      outcome = await result.current.place(ids.slice(0, 2))
    })
    expect(outcome).toMatchObject({ complete: true, placed: [{ key: 0 }, { key: 1 }] })
    await waitFor(() => expect(result.current.set.state.info.kit[0]).not.toBe(kitBefore[0]))
    expect(result.current.set.state.info.kit.slice(2)).toEqual(kitBefore.slice(2))
    expect(kitBefore[12]).toBe(KIT_EMPTY)
  })
})
