import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'

import { clampDx7, dx7FactoryVoice, dx7FromHex, dx7ToHex } from '@/lib/patches/dx7'
import { openWorkspaceDb } from './db'
import { IdbMyPatchStore } from './my-patch-store'
import type { MyPatch } from './types'

const hex = dx7ToHex(dx7FactoryVoice(128))
const patch = (id: string, addedAt: number): MyPatch => ({
  id,
  name: id,
  synth: 'dx7',
  original: hex,
  favourite: false,
  tags: [],
  addedAt,
})

describe('IdbMyPatchStore', () => {
  it('keeps patches oldest first, and forgets a removed one', async () => {
    const db = openWorkspaceDb({ name: 'my-patches-order' })
    const store = new IdbMyPatchStore(db)
    await store.put(patch('b', 2))
    await store.put({ ...patch('a', 1), tags: [' pad ', 'pad'] })
    expect(await store.all()).toEqual([{ ...patch('a', 1), tags: ['pad'] }, patch('b', 2)])
    await store.remove('a')
    expect(await store.all()).toEqual([patch('b', 2)])
  })

  it('skips records that aren’t a whole patch', async () => {
    const db = await openWorkspaceDb({ name: 'my-patches-hostile' })
    await db.put('myPatches', patch('good', 1))
    const bad = [
      { id: 'short', original: 'abcd' },
      { id: 'out-of-range', original: 'ff'.repeat(156) },
      { id: 'bad-edit', edit: 'nonsense' },
      { id: 'no-name', name: 7 },
      { id: 'other-synth', synth: 'cz101' },
      { id: 'bad-tags', tags: [3] },
    ]
    for (const changes of bad) await db.put('myPatches', { ...patch('x', 2), ...changes } as never)
    expect(await new IdbMyPatchStore(Promise.resolve(db)).all()).toEqual([patch('good', 1)])
  })
})

describe('clampDx7', () => {
  it('brings a voice with out-of-range values to one that reads back', () => {
    const wild = { ...dx7FactoryVoice(128), feedback: 99, transpose: 120 }
    expect(dx7FromHex(dx7ToHex(wild))).toBeNull()
    const tame = clampDx7(wild)
    expect(tame).toMatchObject({ feedback: 7, transpose: 48 })
    expect(dx7FromHex(dx7ToHex(tame))).toEqual(tame)
  })
})
