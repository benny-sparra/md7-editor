import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { serialiseLoadInfo } from '@/lib/card/serialise'
import { MANIFEST_PATH } from '@/lib/card/types'
import type { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { typicalCard } from '@/test/fixtures/cards'
import { emptySet, typicalSet } from '@/test/fixtures/sets'

import { applyPlan } from './apply'
import {
  ACTIVE_PATH,
  CARD_SET_LIMITS,
  activeOnCard,
  readCardSets,
  serialiseSetFile,
} from './card-sets'
import { planActivate, planApply, readCardState, type PlanOptions } from './plan-apply'
import type { SetRecord } from './types'

const card = () => new MemoryCardStore(typicalCard().files, { label: 'typical' })

const text = async (store: MemoryCardStore, path: string) =>
  new TextDecoder().decode(await store.read(path))

async function read(store: MemoryCardStore) {
  const { cardSets, manifestText } = await readCardState(store)
  return { ...cardSets, active: activeOnCard(cardSets, manifestText), manifestText }
}

async function apply(
  store: MemoryCardStore,
  library: MemorySampleLibrary,
  set: SetRecord,
  options: PlanOptions & { removeUnused?: boolean } = {},
) {
  const plan = await planApply(set, await readCardState(store), library, options)
  await applyPlan(store, plan, (id) => library.readMd7(id), {
    removeUnused: options.removeUnused ?? false,
  })
  return plan
}

async function activate(store: MemoryCardStore, id: string) {
  const writes = planActivate(await readCardState(store), id)!
  await applyPlan(store, writes, () => Promise.reject(new Error('no audio')), {
    removeUnused: false,
  })
  return writes
}

/** The typical Set, and a second holding its first two samples. */
async function twoSets() {
  const { set: full, library } = await typicalSet()
  const slots = full.info.slots.slice(0, 2)
  const files = Object.fromEntries(
    slots.map(({ file }) => [file.toLowerCase(), full.files[file.toLowerCase()]!]),
  )
  const small: SetRecord = {
    ...emptySet({ id: 'set-small', name: 'Small' }),
    info: { ...emptySet().info, slots },
    files,
  }
  return { full, small, library }
}

/** A card holding both sets, with the small one active. */
async function cardWithTwo() {
  const { full, small, library } = await twoSets()
  const store = card()
  await apply(store, library, full)
  await apply(store, library, small)
  return { full, small, library, store }
}

describe('several sets on one card', () => {
  it('keeps both, sharing their samples, with the last applied active', async () => {
    const { store } = await cardWithTwo()
    const state = await read(store)
    expect(state.sets.map((set) => set.name)).toEqual(['Small', 'Typical'])
    expect(state.active).toEqual({ id: 'set-small', changed: false })
    expect(state.pointer).toBe('set-small')
    expect(state.broken).toEqual([])
    // Nothing was copied into the root: the second set found its samples on the card.
    expect((await store.list()).filter((entry) => /\.wav$/i.test(entry.path))).toEqual([])
    // Each set file is a manifest the MD-7 can load as it is, plus the set's id and name.
    const file = JSON.parse(await text(store, 'SETS/set-small.json'))
    expect(file).toMatchObject({ version: 3, id: 'set-small', name: 'Small' })
  })

  it('switches without writing any audio', async () => {
    const { store, full } = await cardWithTwo()
    const writes = await activate(store, full.id)
    expect(writes.writes).toEqual([])
    expect(await text(store, MANIFEST_PATH)).toBe(serialiseLoadInfo(full.info))
    expect(await text(store, ACTIVE_PATH)).toBe(full.id)
    expect((await read(store)).active).toEqual({ id: full.id, changed: false })
  })

  it('keeps edits the MD-7 made to the active set when switching away', async () => {
    const { store, small, full } = await cardWithTwo()
    const edited = { ...small.info, kit: small.info.kit.with(0, small.info.slots[0]!.slot) }
    await store.write(MANIFEST_PATH, serialiseLoadInfo(edited))
    expect((await read(store)).active).toEqual({ id: small.id, changed: true })
    await activate(store, full.id)
    const kept = (await read(store)).sets.find((set) => set.id === small.id)
    expect(kept?.info.kit).toEqual(edited.kit)
  })

  it('reads a switch that stopped before SETS/active was written', async () => {
    const { store, full, small } = await cardWithTwo()
    await store.write(MANIFEST_PATH, serialiseLoadInfo(full.info))
    expect((await read(store)).active).toEqual({ id: full.id, changed: false })
    // Switching back must not write the full set's manifest over the small one's.
    await activate(store, small.id)
    const kept = (await read(store)).sets.find((set) => set.id === small.id)
    expect(kept?.info.slots).toHaveLength(2)
  })

  it('adds a set without changing what the card plays', async () => {
    const { full, small, library } = await twoSets()
    const store = card()
    await apply(store, library, full)
    const before = await text(store, MANIFEST_PATH)
    const plan = await apply(store, library, small, { activate: false })
    expect(plan).toMatchObject({ manifest: 'kept', optional: true, pointer: null, dropped: [] })
    expect(await text(store, MANIFEST_PATH)).toBe(before)
    expect((await read(store)).active.id).toBe(full.id)
  })

  it('keeps the set an older card was playing when the caller knows it', async () => {
    const { full, small, library } = await twoSets()
    const store = card()
    const plan = await apply(store, library, small, {
      current: { id: full.id, name: 'Old kit' },
    })
    expect(plan.keep?.name).toBe('Old kit')
    expect(plan.dropped).toEqual([])
    expect((await read(store)).sets.map((set) => set.name)).toEqual(['Old kit', 'Small'])
  })

  it('never removes a sample another set on the card uses', async () => {
    const { store, small, library, full } = await cardWithTwo()
    const [first] = small.info.slots
    const emptied = { ...small, info: { ...small.info, slots: [] }, files: {} }
    const plan = await apply(store, library, emptied, { removeUnused: true })
    expect(plan.removable).toEqual([])
    expect(await store.exists(first!.file)).toBe(true)

    // With the full set emptied too, nothing uses its samples.
    const last = await apply(
      store,
      library,
      { ...full, info: { ...full.info, slots: [] }, files: {} },
      { removeUnused: true },
    )
    expect(last.removable).toHaveLength(full.info.slots.length)
    expect(await store.exists(first!.file)).toBe(false)
  })

  it('offers nothing for activation of a set the card lacks', async () => {
    const { store } = await cardWithTwo()
    expect(planActivate(await readCardState(store), 'nope')).toBeNull()
  })
})

describe('readCardSets with a hostile card', () => {
  const readFiles = async (files: [string, string | Uint8Array][]) => {
    const store = new MemoryCardStore(files)
    return (await readCardState(store)).cardSets
  }
  const good = () => serialiseSetFile({ id: 'ok', name: 'Fine', info: emptySet().info })
  const named = (id: string) => serialiseSetFile({ id, name: 'X', info: emptySet().info })
  const slot = {
    slot: 258,
    file: '../../escape.wav',
    start: 0,
    end: 0,
    sample_rate_hz: 48_000,
    channels: 1,
    frames: 1,
    duration_ms: 0,
  }

  it.each([
    ['bad JSON', 'SETS/bad.json', '{"version": 3,'],
    ['an array', 'SETS/bad.json', '[]'],
    ['no manifest', 'SETS/bad.json', '{"id":"bad","name":"X"}'],
    ['an oversized file', 'SETS/bad.json', ' '.repeat(CARD_SET_LIMITS.fileBytes + 1)],
    ['an id that is a path', 'SETS/bad.json', named('../../load_info')],
    ['an id unlike its file name', 'SETS/bad.json', named('other')],
    ['a file name that is no id', 'SETS/a b;c.json', named('a b;c')],
    [
      'a slot file outside the card',
      'SETS/bad.json',
      JSON.stringify({ id: 'bad', name: 'X', kit: [], slots: [slot] }),
    ],
  ])('lists %s as broken and reads the rest', async (_, path, contents) => {
    const result = await readFiles([
      [path, contents],
      ['SETS/ok.json', good()],
    ])
    expect(result.broken).toEqual([path])
    expect(result.sets.map((set) => set.id)).toEqual(['ok'])
  })

  it.each([
    ['a path', '../load_info'],
    ['oversized', 'a'.repeat(CARD_SET_LIMITS.activeBytes + 1)],
    ['empty', ''],
  ])('ignores SETS/active when it is %s', async (_, contents) => {
    expect((await readFiles([['SETS/active', contents]])).pointer).toBeNull()
  })

  it('ignores macOS metadata files and subfolders', async () => {
    const result = await readFiles([
      ['SETS/._ok.json', new Uint8Array(10)],
      ['SETS/old/thing.json', 'x'],
      ['SETS/ok.json.tmp', 'x'],
    ])
    expect(result).toEqual({ sets: [], broken: [], pointer: null })
  })

  it('cleans and shortens names', async () => {
    const info = emptySet().info
    const name = `\u0007Bass\n${'x'.repeat(500)}`
    const result = await readFiles([['SETS/ok.json', serialiseSetFile({ id: 'ok', name, info })]])
    expect(result.sets[0]!.name).toHaveLength(CARD_SET_LIMITS.nameChars)
    expect(result.sets[0]!.name.startsWith('Bass x')).toBe(true)
  })

  it('stops reading after the set limit', async () => {
    const files = Array.from({ length: CARD_SET_LIMITS.sets + 2 }, (_, n): [string, string] => [
      `SETS/s${n}.json`,
      named(`s${n}`),
    ])
    const result = await readFiles(files)
    expect(result.sets).toHaveLength(CARD_SET_LIMITS.sets)
    expect(result.broken).toHaveLength(2)
  })

  it('removes nothing from a card with a set it cannot read', async () => {
    const { set, library } = await typicalSet()
    const store = card()
    await store.write('SETS/bad.json', 'not json')
    const plan = await planApply(
      { ...set, info: { ...set.info, slots: [] }, files: {} },
      await readCardState(store),
      library,
    )
    expect(plan.dropped.length).toBeGreaterThan(0)
    expect(plan).toMatchObject({ removable: [], removalBlocked: true })
  })

  it('reads a card with no sets', async () => {
    const store = card()
    const entries = []
    for await (const entry of store.walk()) entries.push(entry)
    expect(await readCardSets(store, entries)).toEqual({ sets: [], broken: [], pointer: null })
  })
})
