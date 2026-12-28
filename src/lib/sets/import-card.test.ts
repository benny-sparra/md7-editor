import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { MANIFEST_PATH, type LoadInfo } from '@/lib/card/types'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { firmwareManifest, typicalCard } from '@/test/fixtures/cards'
import { cardInfo, SET_FIXTURE_TIME, typicalSet } from '@/test/fixtures/sets'
import { acidChunk, makeWav, md7Wav } from '@/test/fixtures/wav'

import { importCard } from './import-card'
import { planApply, readCardState } from './plan-apply'

describe('importCard', () => {
  it('keeps the card as a Set backed by Library samples', async () => {
    const card = typicalCard()
    const store = new MemoryCardStore(card.files, { label: 'typical' })
    const state = await readCardState(store)
    const library = new MemorySampleLibrary({ now: () => SET_FIXTURE_TIME })
    const { set, issues } = await importCard(store, state.entries, cardInfo(card), library, {
      id: 'imported',
      now: () => 42,
    })
    expect(issues).toEqual([])
    const expected = await typicalSet()
    expect(set).toEqual({
      ...expected.set,
      id: 'imported',
      name: 'typical',
      createdAt: 42,
      updatedAt: 42,
    })
    // Only the WAVs the manifest uses go into the Library, not the unused COWBELL.
    expect(await library.list()).toHaveLength(Object.keys(set.files).length)
  })

  it('reads the tempo and key a card file carries', async () => {
    const card = typicalCard()
    const path = cardInfo(card).slots[0]!.file
    const bytes = makeWav({ chunks: [acidChunk({ bpm: 90, root: 57 })] })
    const files = card.files.map((file): typeof file =>
      file[0].toLowerCase() === path.toLowerCase() ? [file[0], bytes] : file,
    )
    const store = new MemoryCardStore(files, { label: 'typical' })
    const library = new MemorySampleLibrary()
    const state = await readCardState(store)
    const { set } = await importCard(store, state.entries, cardInfo(card), library)
    const sample = await library.get(set.files[path.toLowerCase()]!)
    expect(sample?.music).toEqual({ bpm: 90, key: { tonic: 9 }, oneShot: false })
  })

  it('plans no writes when applied straight back to the same card', async () => {
    const card = typicalCard()
    const store = new MemoryCardStore(card.files, { label: 'typical' })
    const library = new MemorySampleLibrary()
    const state = await readCardState(store)
    const { set } = await importCard(store, state.entries, cardInfo(card), library)
    const plan = await planApply(set, state, library)
    expect(plan.writes).toEqual([])
    expect(plan.manifest).toBe('same')
    // All that's left is to add it to the card's list of sets.
    expect(plan.setFile).not.toBeNull()
  })

  it('turns missing and unreadable files into issues', async () => {
    const good = md7Wav(100)
    const record = (slot: number, file: string) => ({
      slot,
      file,
      start: 0,
      end: 0,
      sample_rate_hz: 48_000,
      channels: 1,
      frames: 100,
      duration_ms: 2,
      pitch: { mode: 'original' as const, base_note: 60, fine_cents: 0 },
    })
    const info: LoadInfo = {
      version: 3,
      trim_unit: 'frames',
      kit: Array<number>(13).fill(65535),
      slots: [record(258, 'GOOD.wav'), record(259, 'GONE.wav'), record(260, 'BAD.wav')],
    }
    const store = new MemoryCardStore([
      [MANIFEST_PATH, firmwareManifest(info)],
      ['good.WAV', good],
      ['BAD.wav', 'not a wav'],
    ])
    const state = await readCardState(store)
    const library = new MemorySampleLibrary()
    const { set, issues } = await importCard(store, state.entries, info, library)
    expect(issues).toEqual([
      { code: 'slot.file-missing', severity: 'error', path: 'GONE.wav', slot: 259 },
      { code: 'wav.unreadable', severity: 'error', path: 'BAD.wav' },
    ])
    expect(Object.keys(set.files)).toEqual(['good.wav'])
    expect(await library.readMd7(set.files['good.wav'])).toEqual(good)
    expect(set.info).toEqual(info)
    expect(set.origin).toEqual({ kind: 'card', cardLabel: 'MD7' })
  })
})
