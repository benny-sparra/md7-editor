import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { MemorySetStore } from '@/lib/sets/memory-set-store'
import { describeSetStore } from '@/lib/sets/set-store-contract'
import { emptySet, typicalSet } from '@/test/fixtures/sets'
import { openWorkspaceDb } from './db'
import { WorkspaceError } from './errors'
import { IdbSetStore } from './set-store'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

describeSetStore('MemorySetStore', async ({ now }) => new MemorySetStore({ now }))

describeSetStore('IdbSetStore', async ({ now }) => new IdbSetStore({ now }))

const rejectsWith = async (promise: Promise<unknown>, code: string) => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(WorkspaceError)
  expect((error as WorkspaceError).code).toBe(code)
}

describe('IdbSetStore', () => {
  it('keeps Sets and versions in the workspace database, for the next store that opens it', async () => {
    const { set } = await typicalSet()
    await new IdbSetStore().put(set)
    const reopened = new IdbSetStore()
    expect(await reopened.get(set.id)).toEqual(set)
    expect(await reopened.versions(set.id)).toHaveLength(1)
  })

  it('indexes each Set by the distinct Library samples it uses', async () => {
    const db = openWorkspaceDb()
    const sets = new IdbSetStore({ db })
    await sets.put(emptySet({ files: { 'a.wav': 'x', 'b.wav': 'x', 'c.wav': 'y' } }))
    const row = await (await db).get('sets', 'set-empty')
    expect(row?.sampleIds).toEqual(['x', 'y'])
    expect(await (await db).getAllKeysFromIndex('sets', 'bySample', 'y')).toEqual(['set-empty'])
  })

  it('keeps both versions when two saves land in the same millisecond', async () => {
    const sets = new IdbSetStore({ now: () => 5_000 })
    await sets.put(emptySet({ name: 'First' }))
    await sets.put(emptySet({ name: 'Second', files: { 'a.wav': 'a' } }))
    await sets.put(emptySet({ name: 'Third', files: { 'b.wav': 'b' } }))
    const versions = await sets.versions('set-empty')
    expect(versions.map((version) => version.savedAt)).toEqual([5_002, 5_001, 5_000])
    expect(versions[0].files).toEqual({ 'b.wav': 'b' })
  })

  it('reports a database it cannot use as a WorkspaceError', async () => {
    expect.assertions(12)
    const db = await openWorkspaceDb()
    db.close()
    const sets = new IdbSetStore({ db: Promise.resolve(db) })
    await rejectsWith(sets.list(), 'unavailable')
    await rejectsWith(sets.put(emptySet()), 'unavailable')
    await rejectsWith(sets.remove('set-empty'), 'unavailable')
    await rejectsWith(sets.versions('set-empty'), 'unavailable')
    await rejectsWith(sets.usedBy('x'), 'unavailable')
    const quota = new IdbSetStore({
      db: Promise.reject(new DOMException('full', 'QuotaExceededError')),
    })
    await rejectsWith(quota.get('set-empty'), 'quota')
  })

  it("doesn't notify subscribers when a save fails", async () => {
    const db = await openWorkspaceDb()
    db.close()
    const sets = new IdbSetStore({ db: Promise.resolve(db) })
    let calls = 0
    sets.subscribe(() => calls++)
    await sets.put(emptySet()).catch(() => undefined)
    expect(calls).toBe(0)
  })

  it('refuses a copy the stored Set has moved on from', async () => {
    const sets = new IdbSetStore()
    await sets.put(emptySet())
    const mine = (await sets.get(emptySet().id))!
    const theirs = (await new IdbSetStore().get(mine.id))!
    await new IdbSetStore().put({ ...theirs, name: 'Theirs' })
    await rejectsWith(sets.put({ ...mine, name: 'Mine' }), 'conflict')
    expect((await sets.get(mine.id))?.name).toBe('Theirs')
    expect(await sets.versions(mine.id)).toHaveLength(2)
  })
})
