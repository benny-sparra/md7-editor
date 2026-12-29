// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import { emptyLoadInfo } from '@/lib/card/parse'
import { KIT_EMPTY, type LoadInfo } from '@/lib/card/types'
import { emptySet, typicalSet } from '@/test/fixtures/sets'
import { MemorySetStore } from './memory-set-store'
import { contentKey } from './set-history'
import type { SetRecord } from './types'
import { forgetUnsavedEdits, keepUnsavedEdits, saveKeptEdits } from './unsaved-edits'

const PREFIX = 'md7-editor.unsaved-edits.'

const withPad = (slot: number): LoadInfo => {
  const info = emptyLoadInfo()
  return { ...info, kit: info.kit.map((value, key) => (key === 0 ? slot : value)) }
}

/** Edits to `set` that put `slot` on the first pad. */
const edits = (set: SetRecord, slot: number, at = 2_000) => ({
  id: set.id,
  info: withPad(slot),
  files: set.files,
  from: [contentKey(set)],
  at,
})

async function storeWith(...sets: SetRecord[]) {
  let clock = 1_000
  const store = new MemorySetStore({ now: () => clock++ })
  for (const set of sets) await store.put(set)
  return store
}

const firstPad = async (store: MemorySetStore, id: string) => (await store.get(id))?.info.kit[0]

beforeEach(() => localStorage.clear())

describe('saveKeptEdits', () => {
  it('saves what each page kept to its own Set, and forgets it', async () => {
    const [a, b] = [emptySet({ id: 'a' }), emptySet({ id: 'b' })]
    const store = await storeWith(a, b)
    expect(keepUnsavedEdits('one', edits(a, 258))).toBe(true)
    expect(keepUnsavedEdits('two', edits(b, 259))).toBe(true)
    expect(await saveKeptEdits(store)).toEqual({ conflict: false })
    expect(await firstPad(store, 'a')).toBe(258)
    expect(await firstPad(store, 'b')).toBe(259)
    expect(localStorage).toHaveLength(0)
  })

  it('brings a whole Set back as it was', async () => {
    const { set } = await typicalSet()
    const store = await storeWith({ ...set, info: emptyLoadInfo(), files: {} })
    const from = [contentKey({ info: emptyLoadInfo(), files: {} })]
    keepUnsavedEdits('one', { id: set.id, info: set.info, files: set.files, from, at: 2_000 })
    await saveKeptEdits(store)
    const { updatedAt: _updatedAt, ...stored } = (await store.get(set.id))!
    const { updatedAt: _before, ...expected } = set
    expect(stored).toEqual(expected)
  })

  it('keeps the earliest of two pages’ edits to one Set, and the other as a version', async () => {
    const set = emptySet()
    const store = await storeWith(set)
    keepUnsavedEdits('later', edits(set, 259, 3_000))
    keepUnsavedEdits('earlier', edits(set, 258, 2_000))
    expect(await saveKeptEdits(store)).toEqual({ conflict: true })
    expect(await firstPad(store, set.id)).toBe(258)
    const versions = await store.versions(set.id)
    expect(versions.map(({ info }) => info.kit[0])).toEqual([258, 259, 258, KIT_EMPTY])
  })

  it('leaves the Set alone when the edits were saved after all and it was edited since', async () => {
    const set = emptySet()
    const store = await storeWith(set)
    keepUnsavedEdits('one', edits(set, 258, 1_001))
    await store.put({ ...set, info: withPad(258) })
    await store.put({ ...set, info: withPad(259) })
    expect(await saveKeptEdits(store)).toEqual({ conflict: false })
    expect(await firstPad(store, set.id)).toBe(259)
    expect(await store.versions(set.id)).toHaveLength(3)
  })

  it('makes one version of edits that two loads save at once', async () => {
    const set = emptySet()
    const store = await storeWith(set)
    keepUnsavedEdits('one', edits(set, 258))
    const both = await Promise.all([saveKeptEdits(store), saveKeptEdits(store)])
    expect(both).toEqual([{ conflict: false }, { conflict: false }])
    expect(await firstPad(store, set.id)).toBe(258)
  })

  it('drops edits to a Set that was deleted', async () => {
    const store = await storeWith()
    keepUnsavedEdits('one', edits(emptySet(), 258))
    expect(await saveKeptEdits(store)).toEqual({ conflict: false })
    expect(await store.list()).toEqual([])
    expect(localStorage).toHaveLength(0)
  })

  it('drops anything it can’t read, and touches nothing else', async () => {
    const set = emptySet()
    const store = await storeWith(set)
    keepUnsavedEdits('good', edits(set, 258))
    const good = JSON.parse(localStorage.getItem(`${PREFIX}good`)!) as object
    forgetUnsavedEdits('good')
    const bad = [
      '',
      'null',
      '[]',
      '{"id":"set-empty"}',
      JSON.stringify({ ...good, id: 7 }),
      JSON.stringify({ ...good, at: 'now' }),
      JSON.stringify({ ...good, from: 'x' }),
      JSON.stringify({ ...good, from: [1] }),
      JSON.stringify({ ...good, files: null }),
      JSON.stringify({ ...good, files: { 'a.wav': 1 } }),
      JSON.stringify({ ...good, manifest: '{' }),
    ]
    for (const [index, text] of bad.entries()) localStorage.setItem(PREFIX + index, text)
    localStorage.setItem('md7-editor.active-set', set.id)
    expect(await saveKeptEdits(store)).toEqual({ conflict: false })
    expect(await store.versions(set.id)).toHaveLength(1)
    expect(localStorage).toHaveLength(1)
  })
})
