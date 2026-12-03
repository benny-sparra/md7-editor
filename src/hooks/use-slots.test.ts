import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { FsaCardStore } from '@/lib/card/adapters/fsa-card-store'
import { FakeFileSystem } from '@/lib/card/adapters/test/fake-fs-handle'
import type { CardStore } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { KIT_EMPTY, SLOT_COUNT } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import type { WavInfo } from '@/lib/wav/types'
import { brokenCard, typicalCard } from '@/test/fixtures/cards'
import { md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { useCard } from './use-card'
import { useSlots } from './use-slots'

async function renderSlots(store: CardStore, device: FakeDevice = fakeDevice()) {
  device.card = store
  const hook = renderHook(
    () => {
      const card = useCard()
      return { card, slots: useSlots(card) }
    },
    { wrapper: withDevice(device) },
  )
  await act(() => hook.result.current.card.actions.open())
  await waitFor(() => expect(hook.result.current.card.state.probing).toBe(0))
  return { device, ...hook }
}

const header = (bytes: Uint8Array): WavInfo => {
  const result = readWavInfo(bytes)
  if (result.status !== 'ok') throw new Error('bad fixture')
  return result.info
}

async function addSample(device: FakeDevice, name: string, bytes = md7Wav(4800)) {
  const info = header(bytes)
  return device.library.add({
    name,
    fileName: `${name}.wav`,
    original: bytes,
    originalInfo: info,
    md7: bytes,
    md7Info: info,
  })
}

describe('useSlots', () => {
  it('lists every slot with its file, kit keys, tuning and header', async () => {
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files))
    const { rows } = result.current.slots.state
    expect(rows).toHaveLength(SLOT_COUNT)
    expect(rows[0]).toMatchObject({
      slot: 258,
      displayName: 'KICK.wav',
      kitKeys: [0],
      semitones: 0,
      cents: 0,
      wav: { frames: 28_800 },
      issues: [],
    })
    expect(rows[5]).toMatchObject({ slot: 263, semitones: -5, cents: -12, kitKeys: [5] })
    expect(rows[8]).toMatchObject({ slot: 266, kitKeys: [6] })
    expect(rows[9]).toMatchObject({ slot: 267, record: null, displayName: null, kitKeys: [] })
  })

  it('cuts display names to the 20 characters the device shows', async () => {
    const card = new MemoryCardStore([['A_VERY_LONG_SAMPLE_NAME.wav', md7Wav(10)]])
    const { result } = await renderSlots(card)
    await act(() => result.current.slots.actions.assign(300, 'A_VERY_LONG_SAMPLE_NAME.wav'))
    expect(result.current.slots.state.rows[300 - 258].displayName).toBe('A_VERY_LONG_SAMPLE_N')
  })

  it('attaches slot issues to their rows', async () => {
    const { result } = await renderSlots(new MemoryCardStore(brokenCard().files))
    const withIssues = result.current.slots.state.rows.filter((row) => row.issues.length > 0)
    expect(withIssues.length).toBeGreaterThan(0)
    for (const row of withIssues) {
      for (const issue of row.issues) expect(issue.slot).toBe(row.slot)
    }
  })

  it('assigns a card file to a slot with its measured format', async () => {
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files))
    let ok = false
    await act(async () => {
      ok = await result.current.slots.actions.assign(270, 'kits/perc/COWBELL.wav')
    })
    expect(ok).toBe(true)
    expect(result.current.slots.state.rows[270 - 258].record).toMatchObject({
      file: 'kits/perc/COWBELL.wav',
      frames: 12_000,
      sample_rate_hz: 48_000,
      channels: 1,
      duration_ms: 250,
    })
    expect(result.current.card.state.dirty).toBe(true)
  })

  it('stars the file in a slot, so the star follows the file and survives a reload', async () => {
    const device = fakeDevice()
    device.sampleFavourites.items.add('kits/808/snare.wav')
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files), device)
    await waitFor(() => expect(result.current.slots.state.rows[1]?.favourite).toBe(true))
    expect(result.current.slots.state.rows[0]?.favourite).toBe(false)

    await act(() => result.current.slots.actions.toggleFavourite(258))
    expect(result.current.slots.state.rows[0]?.favourite).toBe(true)
    expect([...device.sampleFavourites.items].sort()).toEqual([
      'kits/808/kick.wav',
      'kits/808/snare.wav',
    ])

    // Clearing the slot leaves the file starred; putting it in another slot shows the star there.
    act(() => result.current.slots.actions.clear(258))
    expect(result.current.slots.state.rows[0]?.favourite).toBe(false)
    await act(() => result.current.slots.actions.assign(300, 'kits/808/KICK.wav'))
    expect(result.current.slots.state.rows[300 - 258]?.favourite).toBe(true)

    await act(() => result.current.slots.actions.toggleFavourite(259))
    expect(device.sampleFavourites.items.has('kits/808/snare.wav')).toBe(false)
  })

  it('keeps the old star when saving a favourite fails', async () => {
    const device = fakeDevice()
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files), device)
    device.sampleFavourites.failWith = 'quota'
    let ok = true
    await act(async () => {
      ok = await result.current.slots.actions.toggleFavourite(258)
    })
    expect(ok).toBe(false)
    expect(result.current.slots.state.rows[0]?.favourite).toBe(false)
    expect(result.current.slots.state.error).toEqual({ code: 'workspace.quota', slot: 258 })
  })

  it('refuses to assign a file that is not a readable WAV', async () => {
    const card = new MemoryCardStore([['NOTES.wav', 'hello']])
    const { result } = await renderSlots(card)
    let ok = true
    await act(async () => {
      ok = await result.current.slots.actions.assign(258, 'NOTES.wav')
    })
    expect(ok).toBe(false)
    expect(result.current.slots.state.error).toEqual({ code: 'wav.unreadable', slot: 258 })
    expect(result.current.card.state.dirty).toBe(false)
  })

  it('replaces a file, resetting trim and tuning', async () => {
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files))
    await act(() => result.current.slots.actions.replace(263, 'kits/perc/COWBELL.wav'))
    expect(result.current.slots.state.rows[263 - 258]).toMatchObject({
      semitones: 0,
      cents: 0,
      record: { start: 0, end: 0, file: 'kits/perc/COWBELL.wav' },
    })
  })

  it('clears a slot and the kit keys that used it', async () => {
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files))
    act(() => result.current.slots.actions.clear(258))
    expect(result.current.slots.state.rows[0].record).toBeNull()
    expect(result.current.card.state.info.kit[0]).toBe(KIT_EMPTY)
  })

  it('trims and tunes', async () => {
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files))
    act(() => result.current.slots.actions.trim(258, 100, 2000))
    act(() => result.current.slots.actions.tune(258, 12, -50))
    expect(result.current.slots.state.rows[0]).toMatchObject({
      semitones: 12,
      cents: -50,
      record: { start: 100, end: 2000, pitch: { base_note: 72, fine_cents: -50 } },
    })
  })

  it('copies a library sample into samples/ and assigns it', async () => {
    const device = fakeDevice()
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files), device)
    const sample = await addSample(device, 'Big Kick! (Layered)')
    let ok = false
    await act(async () => {
      ok = await result.current.slots.actions.assignSample(280, sample.id)
    })
    expect(ok).toBe(true)
    const record = result.current.slots.state.rows[280 - 258].record
    expect(record).toMatchObject({ file: 'samples/Big Kick_ _Layer.wav', frames: 4800 })
    // A second copy of a sample with the same name gets its own file.
    const other = await addSample(device, 'Big Kick! (Layered)', md7Wav(960))
    await act(() => result.current.slots.actions.assignSample(281, other.id))
    expect(result.current.slots.state.rows[281 - 258].record?.file).toBe(
      'samples/Big Kick_ _Lay_2.wav',
    )
  })

  it('gives same-named samples their own files when assigned back to back', async () => {
    const device = fakeDevice()
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files), device)
    const first = await addSample(device, 'Hat', md7Wav(4800))
    const second = await addSample(device, 'Hat', md7Wav(960))
    // Both start before the card's entries update, as "Add all to free slots" does.
    const { assignSample } = result.current.slots.actions
    await act(async () => {
      await assignSample(280, first.id)
      await assignSample(281, second.id)
    })
    const files = [280, 281].map((slot) => result.current.slots.state.rows[slot - 258].record?.file)
    expect(new Set(files).size).toBe(2)
  })

  it('reports a library sample that is gone', async () => {
    const { result } = await renderSlots(new MemoryCardStore(typicalCard().files))
    await act(() => result.current.slots.actions.assignSample(280, 'missing'))
    expect(result.current.slots.state.error).toEqual({ code: 'workspace.not-found', slot: 280 })
  })

  it('leaves the slot alone when the copy onto the card fails', async () => {
    const device = fakeDevice()
    const fs = new FakeFileSystem(typicalCard().files)
    const { result } = await renderSlots(await FsaCardStore.open(fs.root), device)
    const sample = await addSample(device, 'KICK')
    fs.fail('write', 'QuotaExceededError')
    let ok = true
    await act(async () => {
      ok = await result.current.slots.actions.assignSample(280, sample.id)
    })
    expect(ok).toBe(false)
    expect(result.current.card.state.error).toMatchObject({ action: 'write', code: 'card.quota' })
    expect(result.current.slots.state.rows[280 - 258].record).toBeNull()
  })
})
