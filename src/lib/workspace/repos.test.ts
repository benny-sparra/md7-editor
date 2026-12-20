import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IdbCardSnapshotStore } from './card-snapshots'
import { openWorkspaceDb } from './db'
import { IdbPatchMetaStore } from './patch-meta'
import { IdbSampleFavouriteStore } from './sample-favourites'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

describe('IdbPatchMetaStore', () => {
  it('stores favourites and tags by patch index, tidying the tags', async () => {
    const store = new IdbPatchMetaStore()
    expect(await store.all()).toEqual([])
    await store.set({ index: 12, favourite: true, tags: [] })
    await store.set({ index: 3, favourite: false, tags: [' warm ', 'pad', '', 'warm'] })
    await store.set({ index: 12, favourite: true, tags: ['lead'] })
    expect(await store.all()).toEqual([
      { index: 3, favourite: false, tags: ['warm', 'pad'] },
      { index: 12, favourite: true, tags: ['lead'] },
    ])
  })

  it('keeps an edited Juno patch, with or without a favourite or tags, until it’s reset', async () => {
    const store = new IdbPatchMetaStore(openWorkspaceDb())
    const juno = '14310066002366053a00566c03312d20001a'
    await store.set({ index: 0, favourite: false, tags: [], juno })
    expect(await new IdbPatchMetaStore().all()).toEqual([
      { index: 0, favourite: false, tags: [], juno },
    ])
    await store.set({ index: 0, favourite: false, tags: [], juno: undefined })
    expect(await store.all()).toEqual([])
  })

  it('keeps an edited DX7 voice the same way', async () => {
    const store = new IdbPatchMetaStore(openWorkspaceDb())
    const dx7 = '00'.repeat(156)
    await store.set({ index: 128, favourite: false, tags: [], dx7 })
    expect(await new IdbPatchMetaStore().all()).toEqual([
      { index: 128, favourite: false, tags: [], dx7 },
    ])
    await store.set({ index: 128, favourite: false, tags: [], dx7: undefined })
    expect(await store.all()).toEqual([])
  })

  it('forgets a patch that is no longer a favourite and has no tags', async () => {
    const store = new IdbPatchMetaStore(openWorkspaceDb())
    await store.set({ index: 1, favourite: true, tags: [] })
    await store.set({ index: 1, favourite: false, tags: [] })
    await store.set({ index: 2, favourite: false, tags: [' '] })
    expect(await store.all()).toEqual([])
  })
})

describe('IdbSampleFavouriteStore', () => {
  it('stars and unstars card files, ignoring case', async () => {
    const store = new IdbSampleFavouriteStore()
    expect(await store.all()).toEqual([])
    await store.set('kits/808/KICK.wav', true)
    await store.set('kits/808/SNARE.wav', true)
    await store.set('KITS/808/snare.WAV', false)
    expect(await store.all()).toEqual(['kits/808/kick.wav'])
  })
})

describe('IdbCardSnapshotStore', () => {
  const snapshot = (cardLabel: string, takenAt: number, manifestText: string) => ({
    cardLabel,
    takenAt,
    manifestText,
  })

  it('lists snapshots per card, newest first', async () => {
    const store = new IdbCardSnapshotStore(openWorkspaceDb())
    await store.add(snapshot('MD7', 100, '{"a":1}'))
    await store.add(snapshot('OTHER', 150, '{"a":1}'))
    await store.add(snapshot('MD7', 300, '{"a":3}'))
    await store.add(snapshot('MD7', 200, '{"a":2}'))
    await store.add(snapshot('MD7-2', 400, '{"z":1}'))

    expect(await store.list('MD7')).toEqual([
      snapshot('MD7', 300, '{"a":3}'),
      snapshot('MD7', 200, '{"a":2}'),
      snapshot('MD7', 100, '{"a":1}'),
    ])
    expect(await store.list('OTHER')).toEqual([snapshot('OTHER', 150, '{"a":1}')])
    expect(await store.list('missing')).toEqual([])
    expect(await store.latest('MD7')).toEqual(snapshot('MD7', 300, '{"a":3}'))
    expect(await store.latest('missing')).toBeUndefined()
  })

  it('keeps one snapshot per manifest, moving a repeat to the front', async () => {
    const store = new IdbCardSnapshotStore()
    await store.add(snapshot('MD7', 100, 'one'))
    await store.add(snapshot('MD7', 200, 'two'))
    await store.add({ ...snapshot('MD7', 300, 'one'), extra: true } as never)
    expect(await store.list('MD7')).toEqual([
      snapshot('MD7', 300, 'one'),
      snapshot('MD7', 200, 'two'),
    ])
    expect(await store.latest('MD7')).toEqual(snapshot('MD7', 300, 'one'))
  })

  it('tells subscribers about each snapshot added, until they unsubscribe', async () => {
    const store = new IdbCardSnapshotStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    await store.add(snapshot('MD7', 100, 'one'))
    expect(listener).toHaveBeenCalledTimes(1)
    unsubscribe()
    await store.add(snapshot('MD7', 200, 'two'))
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('does not notify when adding fails', async () => {
    const failing = Promise.reject(new DOMException('full', 'QuotaExceededError'))
    failing.catch(() => {})
    const store = new IdbCardSnapshotStore(failing)
    const listener = vi.fn()
    store.subscribe(listener)
    await expect(store.add(snapshot('MD7', 100, 'one'))).rejects.toThrow('quota')
    expect(listener).not.toHaveBeenCalled()
  })
})
