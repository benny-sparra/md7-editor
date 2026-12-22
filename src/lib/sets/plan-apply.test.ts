import { describe, expect, it, vi } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { utf8Length } from '@/lib/card/parse'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH, type SlotRecord } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { sha256Hex } from '@/lib/workspace/samples-shared'
import type { LibrarySample } from '@/lib/workspace/types'
import { firmwareExampleCard, typicalCard, type CardFixture } from '@/test/fixtures/cards'
import { emptySet, SET_FIXTURE_TIME, typicalSet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'

import { applyPlan } from './apply'
import { serialiseSetFile } from './card-sets'
import { importCard } from './import-card'
import { planApply, readCardState, renameSetPaths, type CardState } from './plan-apply'
import type { SetRecord } from './types'

/** The card's state, recording each file `planApply` hashes. */
async function stateOf(store: MemoryCardStore, hashed: string[] = []): Promise<CardState> {
  const state = await readCardState(store)
  return {
    ...state,
    hashFile: (path) => {
      hashed.push(path)
      return state.hashFile(path)
    },
  }
}

const cardStore = (card: CardFixture = typicalCard()) =>
  new MemoryCardStore(card.files, { label: card.name })

/** Adds a new WAV to the library and returns a slot record for it at `path`. */
async function addSample(
  library: MemorySampleLibrary,
  path: string,
  slot: number,
  frames: number,
): Promise<{ record: SlotRecord; id: string; bytes: number }> {
  const bytes = md7Wav(frames)
  const read = readWavInfo(bytes)
  if (read.status !== 'ok') throw new Error('bad fixture')
  const sample = await library.add({
    name: path,
    fileName: path,
    original: bytes,
    originalInfo: read.info,
    md7: bytes,
    md7Info: read.info,
  })
  const record: SlotRecord = {
    slot,
    file: path,
    start: 0,
    end: 0,
    sample_rate_hz: 48_000,
    channels: 1,
    frames,
    duration_ms: Math.floor(frames / 48),
    pitch: { mode: 'original', base_note: 60, fine_cents: 0 },
  }
  return { record, id: sample.id, bytes: bytes.byteLength }
}

const withSlots = (set: SetRecord, slots: SlotRecord[], files: Record<string, string>) => ({
  ...set,
  info: { ...set.info, slots },
  files,
})

describe('planApply', () => {
  it('only lists the Set on a card that already holds its audio and manifest', async () => {
    const { set, library } = await typicalSet()
    const store = cardStore()
    const plan = await planApply(set, await stateOf(store), library)
    expect(plan.writes).toEqual([])
    expect(plan.manifest).toBe('same')
    expect(plan.setFile?.path).toBe('SETS/set-typical.json')
    expect(plan.pointer).toBe(set.id)
    expect(plan.totalBytes).toBe(utf8Length(plan.setFile!.text + plan.pointer))
    expect(plan.unchanged).toHaveLength(set.info.slots.length)
    expect(plan.removable).toEqual([])
    expect(plan.unresolved).toEqual([])
    expect(plan.issues.filter((issue) => issue.severity === 'error')).toEqual([])

    await applyPlan(store, plan, (id) => library.readMd7(id), { removeUnused: false })
    const again = await planApply(set, await stateOf(store), library)
    expect(again).toMatchObject({ setFile: null, keep: null, pointer: null, totalBytes: 0 })
  })

  it('sends only the manifest when a trim, pitch or kit key changed', async () => {
    const { set, library } = await typicalSet()
    const slots = set.info.slots.map((record, index) =>
      index === 0 ? { ...record, start: 100 } : record,
    )
    const changed = { ...set, info: { ...set.info, slots, kit: set.info.kit.toReversed() } }
    const plan = await planApply(changed, await stateOf(cardStore()), library)
    expect(plan.writes).toEqual([])
    expect(plan.manifest).toBe('changed')
    expect(plan.manifestText).toBe(serialiseLoadInfo(changed.info))
    expect(plan.manifestHash).toBe(await sha256Hex(plan.manifestText))
    expect(plan.totalBytes).toBe(utf8Length(plan.manifestText + plan.setFile!.text + plan.pointer))
  })

  it('sends two added samples and the manifest', async () => {
    const { set, library } = await typicalSet()
    const a = await addSample(library, 'new/ONE.wav', 300, 1000)
    const b = await addSample(library, 'new/TWO.wav', 301, 2000)
    const added = withSlots(set, [...set.info.slots, a.record, b.record], {
      ...set.files,
      'new/one.wav': a.id,
      'new/two.wav': b.id,
    })
    const plan = await planApply(added, await stateOf(cardStore()), library)
    // New samples join the pool in the card root, and the set's paths follow them.
    expect(plan.writes).toEqual([
      { path: 'ONE.wav', sampleId: a.id, bytes: a.bytes },
      { path: 'TWO.wav', sampleId: b.id, bytes: b.bytes },
    ])
    expect(plan.renames).toEqual({ 'new/one.wav': 'ONE.wav', 'new/two.wav': 'TWO.wav' })
    expect(plan.manifest).toBe('changed')
    expect(plan.totalBytes).toBe(
      a.bytes + b.bytes + utf8Length(plan.manifestText + plan.setFile!.text + plan.pointer),
    )
    // The new files count as present when validating the card as it will be.
    expect(plan.issues.filter((issue) => issue.code === 'slot.file-missing')).toEqual([])
  })

  // Names every plain object answers to without holding them.
  it.each(['constructor', '__proto__'])('handles a slot file named %s', async (name) => {
    const { set, library } = await typicalSet()
    const [record] = set.info.slots
    const named = withSlots(set, [{ ...record, file: name }], {})
    const plan = await planApply(named, await stateOf(cardStore()), library)
    expect(plan).toMatchObject({ unresolved: [name], renames: {} })
    expect(renameSetPaths(named, {}).info.slots[0].file).toBe(name)

    // Imported from a card, it keeps its sample.
    const store = new MemoryCardStore([[name, md7Wav(10)]])
    const info = { ...named.info, slots: [{ ...record, file: name }] }
    const imported = await importCard(store, await store.list(), info, library)
    expect(Object.keys(imported.set.files)).toEqual([name])
    expect(Object.keys(renameSetPaths(imported.set, {}).files)).toEqual([name])
  })

  it('never reads an oversized manifest, but still treats the card as having one', async () => {
    const { set, library } = await typicalSet()
    const store = new MemoryCardStore([[MANIFEST_PATH, ' '.repeat(65_537)]])
    const reads = [vi.spyOn(store, 'read'), vi.spyOn(store, 'readRange')]
    const card = await readCardState(store)
    for (const read of reads) expect(read).not.toHaveBeenCalled()
    expect(card.manifestText).toBe('')
    const plan = await planApply(set, card, library)
    expect(plan).toMatchObject({ optional: true, manifest: 'changed', removalBlocked: true })
  })

  // The MD-7 lists 32 entries of a folder (ref 06 §3): every set's samples, anything else in
  // the root and the `SETS/` folder count.
  it.each([
    [29, []],
    [30, [{ code: 'folder.over-limit', path: '', data: { limit: 32, actual: 33 } }]],
  ])('warns once the root holds too much, with %i other WAVs', async (strays, expected) => {
    const library = new MemorySampleLibrary()
    const added = await addSample(library, 'NEW.wav', 300, 1000)
    const theirs = await addSample(library, 'OTHER.wav', 301, 2000)
    const other = withSlots(emptySet(), [theirs.record], { 'other.wav': theirs.id })
    const store = new MemoryCardStore([
      [
        'SETS/set-other.json',
        serialiseSetFile({ id: 'set-other', name: 'Other', info: other.info }),
      ],
      ['OTHER.wav', md7Wav(2000)],
      ...Array.from({ length: strays }, (_, i): [string, Uint8Array] => [`S${i}.wav`, md7Wav(1)]),
    ])
    const set = withSlots(emptySet(), [added.record], { 'new.wav': added.id })
    const plan = await planApply(set, await stateOf(store), library)
    expect(plan.issues.filter((issue) => issue.code === 'folder.over-limit')).toEqual(
      expected.map((issue) => ({ ...issue, severity: 'warning' })),
    )
  })

  it('sends only the missing half when switching to a Set that shares half its samples', async () => {
    const { set, library } = await typicalSet()
    const kept = set.info.slots.slice(0, 4)
    const extra = [
      await addSample(library, 'other/A.wav', 270, 500),
      await addSample(library, 'other/B.wav', 271, 600),
    ]
    const files: Record<string, string> = {}
    for (const record of kept)
      files[record.file.toLowerCase()] = set.files[record.file.toLowerCase()]
    for (const sample of extra) files[sample.record.file.toLowerCase()] = sample.id
    const other = withSlots(set, [...kept, ...extra.map((sample) => sample.record)], files)

    const plan = await planApply(other, await stateOf(cardStore()), library)
    expect(plan.writes.map((write) => write.path)).toEqual(['A.wav', 'B.wav'])
    expect(plan.unchanged).toEqual(kept.map((record) => record.file))
    expect(plan.removable).toEqual(set.info.slots.slice(4).map((record) => record.file))
  })

  it('offers removed samples for removal, but never files no manifest used', async () => {
    const { set, library } = await typicalSet()
    const [removed, ...rest] = set.info.slots
    const files = { ...set.files }
    delete files[removed.file.toLowerCase()]
    const plan = await planApply(withSlots(set, rest, files), await stateOf(cardStore()), library)
    expect(plan.writes).toEqual([])
    expect(plan.manifest).toBe('changed')
    expect(plan.removable).toEqual([removed.file])
    expect(plan.removable).not.toContain('kits/perc/COWBELL.wav')
  })

  it('never offers mic takes for removal', async () => {
    const card = firmwareExampleCard()
    const plan = await planApply(
      emptySet(),
      await stateOf(cardStore(card)),
      new MemorySampleLibrary(),
    )
    expect(plan.removable).toEqual(['kits/808/KICK_808.wav'])
  })

  it('writes a sample beside a file of the same size and other bytes', async () => {
    const { set, library } = await typicalSet()
    const card = typicalCard()
    const target = 'kits/808/SNARE.wav'
    card.files = card.files.map(([path, data]) => {
      if (path !== target || typeof data === 'string') return [path, data]
      const changed = data.slice()
      changed[changed.length - 1] ^= 0xff
      return [path, changed]
    })
    const hashed: string[] = []
    const plan = await planApply(set, await stateOf(cardStore(card), hashed), library)
    expect(plan.writes).toEqual([
      {
        path: 'SNARE.wav',
        sampleId: set.files[target.toLowerCase()],
        bytes: expect.any(Number),
      },
    ])
    expect(plan.removable).toEqual([target])
    expect(hashed).toContain(target)
  })

  it('takes a file of a different size for another sample without reading it', async () => {
    const { set, library } = await typicalSet()
    const card = typicalCard()
    const target = 'kits/808/CLAP.wav'
    card.files = card.files.map(([path, data]) =>
      path === target ? [path, md7Wav(10)] : [path, data],
    )
    const hashed: string[] = []
    const plan = await planApply(set, await stateOf(cardStore(card), hashed), library)
    expect(plan.writes.map((write) => write.path)).toEqual(['CLAP.wav'])
    expect(hashed).not.toContain(target)
    expect(hashed).toHaveLength(set.info.slots.length - 1)
  })

  it('matches paths without case', async () => {
    const { set, library } = await typicalSet()
    const card = typicalCard()
    card.files = card.files.map(([path, data]) =>
      path === 'kits/808/KICK.wav' ? ['KITS/808/kick.WAV', data] : [path, data],
    )
    const plan = await planApply(set, await stateOf(cardStore(card)), library)
    expect(plan.writes).toEqual([])
    expect(plan.unchanged).toContain('KITS/808/kick.WAV')

    const different = typicalCard()
    different.files = different.files.map(([path, data]) =>
      path === 'kits/808/KICK.wav' ? ['KITS/808/kick.WAV', md7Wav(5)] : [path, data],
    )
    const rewrite = await planApply(set, await stateOf(cardStore(different)), library)
    expect(rewrite.writes.map((write) => write.path)).toEqual(['KICK.wav'])
  })

  it('reports drift against the last apply', async () => {
    const { set, library } = await typicalSet()
    const store = cardStore()
    const original = (await readCardState(store)).manifestText!
    const applied = {
      ...set,
      applied: { cardLabel: 'typical', at: 1, manifestHash: await sha256Hex(original) },
    }
    expect((await planApply(set, await stateOf(store), library)).drift).toBe('unknown')
    expect((await planApply(applied, await stateOf(store), library)).drift).toBe('none')

    // The card was edited elsewhere: its manifest matches neither the last apply nor the Set.
    const slots = set.info.slots.map((record, index) =>
      index === 0 ? { ...record, end: 50 } : record,
    )
    await store.write(MANIFEST_PATH, serialiseLoadInfo({ ...set.info, slots }))
    expect((await planApply(applied, await stateOf(store), library)).drift).toBe('card-changed')

    // A different card is not drift.
    const elsewhere = { ...(await stateOf(store)), label: 'other' }
    expect((await planApply(applied, elsewhere, library)).drift).toBe('unknown')

    // The card was changed to match the Set, so there is nothing to lose.
    await store.write(MANIFEST_PATH, serialiseLoadInfo(set.info))
    const edited = { ...applied, applied: { ...applied.applied, manifestHash: 'stale' } }
    expect((await planApply(edited, await stateOf(store), library)).drift).toBe('none')
  })

  it('fills a missing Library hash from the sample bytes and reports it', async () => {
    class OldLibrary extends MemorySampleLibrary {
      override async get(id: string): Promise<LibrarySample | undefined> {
        const sample = await super.get(id)
        if (sample) delete sample.md7.sha256
        return sample
      }
    }
    const library = new OldLibrary({ now: () => SET_FIXTURE_TIME })
    const { set } = await typicalSet(library)
    const plan = await planApply(set, await stateOf(cardStore()), library)
    expect(plan.writes).toEqual([])
    const ids = Object.values(set.files)
    expect(Object.keys(plan.filledHashes).sort()).toEqual([...ids].sort())
    for (const id of ids) {
      expect(plan.filledHashes[id]).toBe(await sha256Hex(await library.readMd7(id)))
    }
  })

  it('lists paths with no Library sample as unresolved and validates the result', async () => {
    const { set, library } = await typicalSet()
    const a = await addSample(library, 'gone/X.wav', 300, 100)
    const lost = withSlots(set, [...set.info.slots, a.record], { ...set.files })
    const plan = await planApply(lost, await stateOf(cardStore()), library)
    expect(plan.unresolved).toEqual(['gone/X.wav'])
    expect(plan.writes).toEqual([])
    expect(plan.issues).toContainEqual(
      expect.objectContaining({ code: 'slot.file-missing', path: 'gone/X.wav', slot: 300 }),
    )
  })

  it('plans a full write to an empty folder', async () => {
    const { set, library } = await typicalSet()
    const plan = await planApply(set, await stateOf(new MemoryCardStore()), library)
    expect(plan.writes).toHaveLength(set.info.slots.length)
    expect(plan.writes.every((write) => !write.path.includes('/'))).toBe(true)
    expect(plan.manifest).toBe('changed')
    expect(plan.removable).toEqual([])
    expect(plan.issues.filter((issue) => issue.severity === 'error')).toEqual([])
  })
})

describe('planApply’s dropped sounds', () => {
  it('lists what the card plays and an empty set would take away', async () => {
    const card = await stateOf(cardStore())
    const result = await planApply(emptySet(), card, new MemorySampleLibrary())
    expect(result.dropped.length).toBeGreaterThan(0)
    expect(result.dropped).toEqual(expect.arrayContaining(result.removable))
  })

  it('includes a file the set replaces with other audio of the same name', async () => {
    const library = new MemorySampleLibrary()
    const store = cardStore()
    const [path] = (await planApply(emptySet(), await stateOf(store), library)).dropped
    const added = await addSample(library, path, 258, 1234)
    const set: SetRecord = {
      ...emptySet(),
      info: { ...emptySet().info, slots: [added.record] },
      files: { [path.toLowerCase()]: added.id },
    }
    const result = await planApply(set, await stateOf(store), library)
    expect(result.writes.map((write) => write.path)).not.toContain(path)
    expect(result.dropped).toContain(path)
    expect(result.removable).toContain(path)
  })
})
