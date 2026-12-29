import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { deleteDB, type IDBPDatabase } from 'idb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DB_NAME,
  MIGRATIONS,
  databaseOutdated,
  openWorkspaceDb,
  tagKeysOf,
  type Migration,
  type SampleRecord,
} from './db'
import { IdbCardSnapshotStore } from './card-snapshots'
import { IdbPatchMetaStore } from './patch-meta'
import { IdbSampleFavouriteStore } from './sample-favourites'
import { OpfsIdbSampleLibrary } from './sample-library'
import { IdbSetStore } from './set-store'
import type { PatchMeta } from './types'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const record = (id: string, tags: string[]): SampleRecord => ({
  id,
  name: id,
  source: { fileName: `${id}.wav`, info: null },
  md7: {
    info: {
      formatTag: 1,
      extensible: false,
      bitsPerSample: 16,
      channels: 1,
      sampleRate: 48_000,
      frames: 1,
      dataOffset: 44,
      dataBytes: 2,
      fmtBeforeData: true,
    },
    bytes: 46,
  },
  tags,
  addedAt: 1,
  files: { original: 'original.wav', md7: 'md7.wav' },
  tagKeys: tagKeysOf(tags),
})

/** A record as v1–v4 stored it, before `tagKeys`. */
const oldRecord = (id: string, tags: string[]) => {
  const { tagKeys: _tagKeys, ...rest } = record(id, tags)
  return rest as SampleRecord
}

/** A patch's metadata as versions 1–3 stored it, with a free-text note instead of tags. */
const noted = (index: number, favourite: boolean, note: string) =>
  ({ index, favourite, note }) as unknown as PatchMeta

describe('openWorkspaceDb', () => {
  it(`creates ${DB_NAME} with the workspace and Sets stores`, async () => {
    const db = await openWorkspaceDb()
    expect(db.name).toBe('md7-editor')
    expect(db.version).toBe(MIGRATIONS.length)
    expect([...db.objectStoreNames].sort()).toEqual([
      'cardSnapshots',
      'patchMeta',
      'sampleFavourites',
      'samples',
      'setVersions',
      'sets',
    ])
    const tx = db.transaction('samples')
    expect([...tx.store.indexNames].sort()).toEqual(['name', 'role', 'tagKey'])
    expect(tx.store.index('tagKey').multiEntry).toBe(true)
    expect(db.transaction('cardSnapshots').store.keyPath).toEqual(['cardLabel', 'manifestHash'])
    expect([...db.transaction('sets').store.indexNames].sort()).toEqual(['bySample', 'byUpdated'])
    expect(db.transaction('sets').store.index('bySample').multiEntry).toBe(true)
    expect(db.transaction('setVersions').store.keyPath).toEqual(['setId', 'savedAt'])
    expect([...db.transaction('setVersions').store.indexNames]).toEqual(['bySet'])
    db.close()
  })

  it('finds samples by any of their tags, without case', async () => {
    const db = await openWorkspaceDb()
    await db.put('samples', record('a', ['Drums', 'kick']))
    await db.put('samples', record('b', ['drums']))
    expect((await db.getAllFromIndex('samples', 'tagKey', 'drums')).map((r) => r.id)).toEqual([
      'a',
      'b',
    ])
    expect((await db.getAllFromIndex('samples', 'tagKey', 'kick')).map((r) => r.id)).toEqual(['a'])
    db.close()
  })

  it('folds the case of tags stored by v4, keeping the first spelling on each sample', async () => {
    const v4 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 4) })
    await v4.put('samples', oldRecord('a', ['Kick', 'drums', 'kick', 'KICK']))
    await v4.put('samples', oldRecord('b', ['kick']))
    await v4.put('samples', oldRecord('c', []))
    v4.close()

    const v5 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 5) })
    expect(v5.version).toBe(5)
    expect(await v5.get('samples', 'a')).toEqual(record('a', ['Kick', 'drums']))
    // Each sample keeps its own spelling; they count as one tag.
    expect(await v5.get('samples', 'b')).toEqual(record('b', ['kick']))
    expect(await v5.get('samples', 'c')).toEqual(record('c', []))
    expect((await v5.getAllFromIndex('samples', 'tagKey', 'kick')).map((r) => r.id)).toEqual([
      'a',
      'b',
    ])
    expect([...v5.transaction('samples').store.indexNames].sort()).toEqual(['name', 'tagKey'])
    v5.close()
  })

  it('adds the sampleFavourites store to a v1 database', async () => {
    const v1 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 1) })
    await v1.put('patchMeta', noted(3, true, ''))
    v1.close()

    const current = await openWorkspaceDb()
    expect(current.objectStoreNames.contains('sampleFavourites')).toBe(true)
    expect(await current.get('patchMeta', 3)).toEqual({ index: 3, favourite: true, tags: [] })
    current.close()
  })

  it('adds the Sets stores to a v2 database, keeping its samples, snapshots and favourites', async () => {
    const v2 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 2) })
    expect(v2.version).toBe(2)
    const sample = oldRecord('a', ['drums'])
    const snapshot = {
      cardLabel: 'MD7',
      manifestHash: 'abc',
      takenAt: 7,
      manifestText: '{"version":3}',
    }
    await v2.put('samples', sample)
    await v2.put('cardSnapshots', snapshot)
    await v2.put('sampleFavourites', { file: 'kits/808/kick.wav' })
    await v2.put('patchMeta', noted(3, true, 'Bass'))
    v2.close()

    const v3 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 3) })
    expect(v3.version).toBe(3)
    expect(v3.objectStoreNames.contains('sets')).toBe(true)
    expect(v3.objectStoreNames.contains('setVersions')).toBe(true)
    // An upgrade can't read OPFS, so older samples keep no `md7.sha256` until sync fills it in.
    expect(await v3.get('samples', 'a')).toEqual(sample)
    expect(await v3.getAll('cardSnapshots')).toEqual([snapshot])
    expect(await v3.getAll('sampleFavourites')).toEqual([{ file: 'kits/808/kick.wav' }])
    expect(await v3.get('patchMeta', 3)).toEqual(noted(3, true, 'Bass'))
    expect(await v3.count('sets')).toBe(0)
    v3.close()
  })

  it('upgrades a v1 database, running only the newer migrations and keeping its data', async () => {
    const v1 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 1) })
    expect(v1.version).toBe(1)
    await v1.put('samples', oldRecord('a', ['drums']))
    await v1.put('patchMeta', noted(3, true, ''))
    v1.close()

    const ran: number[] = []
    const v1Again: Migration = (db, transaction) => {
      ran.push(1)
      MIGRATIONS[0](db, transaction)
    }
    // A later version that backfills a field on every record through the upgrade transaction.
    const v2: Migration = (_db, transaction) => {
      ran.push(2)
      const store = transaction.objectStore('samples')
      void store.openCursor().then(async function step(cursor): Promise<void> {
        if (!cursor) return
        await cursor.update({ ...cursor.value, tags: [...cursor.value.tags, 'migrated'] })
        return step(await cursor.continue())
      })
    }
    const v3: Migration = () => {
      ran.push(3)
    }

    const upgraded = await openWorkspaceDb({ migrations: [v1Again, v2, v3] })
    expect(upgraded.version).toBe(3)
    expect(ran).toEqual([2, 3])
    expect((await upgraded.get('samples', 'a'))?.tags).toEqual(['drums', 'migrated'])
    expect(await upgraded.get('patchMeta', 3)).toEqual(noted(3, true, ''))
    upgraded.close()
  })

  it('turns a v3 database’s patch notes into tags, split at commas', async () => {
    const v3 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 3) })
    await v3.put('patchMeta', noted(1, false, 'warm pad'))
    await v3.put('patchMeta', noted(2, true, ' Bass, lead ,, Bass'))
    await v3.put('patchMeta', noted(3, true, ''))
    await v3.put('patchMeta', noted(4, false, ' , '))
    v3.close()

    const current = await openWorkspaceDb()
    expect(current.version).toBe(MIGRATIONS.length)
    expect(await current.getAll('patchMeta')).toEqual([
      { index: 1, favourite: false, tags: ['warm pad'] },
      { index: 2, favourite: true, tags: ['Bass', 'lead'] },
      { index: 3, favourite: true, tags: [] },
    ])
    current.close()
  })

  it('drops the DX7 library favourites and My patches stores, keeping everything else', async () => {
    const creates =
      (name: string): Migration =>
      (db) =>
        void (db as unknown as IDBPDatabase).createObjectStore(name, { keyPath: 'id' })
    // What v6 and v9 did before the two features were removed.
    const before = MIGRATIONS.slice(0, 9)
    before[5] = creates('libraryFavourites')
    before[8] = creates('myPatches')
    const v9 = await openWorkspaceDb({ migrations: before })
    expect(v9.version).toBe(9)
    const raw = v9 as unknown as IDBPDatabase
    await raw.put('libraryFavourites', { id: 'amy-01:0' })
    await raw.put('myPatches', { id: 'a', name: 'My Brass' })
    const sample = record('a', ['drums'])
    await v9.put('samples', sample)
    await v9.put('patchMeta', { index: 3, favourite: true, tags: ['Bass'] })
    v9.close()

    const current = await openWorkspaceDb()
    expect(current.version).toBe(MIGRATIONS.length)
    expect([...current.objectStoreNames]).not.toContain('libraryFavourites')
    expect([...current.objectStoreNames]).not.toContain('myPatches')
    expect(await current.getAll('samples')).toEqual([sample])
    expect(await current.getAll('patchMeta')).toEqual([
      { index: 3, favourite: true, tags: ['Bass'] },
    ])
    current.close()
  })

  it('adds the role index to a v6 database, keeping its samples', async () => {
    const v6 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 6) })
    const plain = record('a', ['drums'])
    await v6.put('samples', plain)
    v6.close()

    const v7 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 7) })
    expect(v7.version).toBe(7)
    expect(await v7.getAll('samples')).toEqual([plain])
    expect(await v7.getAllFromIndex('samples', 'role', 'kick')).toEqual([])
    const kick = { ...record('b', []), role: 'kick' as const }
    await v7.put('samples', kick)
    expect(await v7.getAllFromIndex('samples', 'role', 'kick')).toEqual([kick])
    v7.close()
  })

  it('splits a v7 database’s tags at commas, on samples and patches', async () => {
    const v7 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 7) })
    const plain = { ...record('c', ['drums']), role: 'kick' as const }
    // Written as v7's bulk field could: one tag holding a comma.
    await v7.put('samples', record('a', ['Kick, 808', 'kick', ' , ']))
    await v7.put('samples', record('b', ['808,Snare']))
    await v7.put('samples', plain)
    await v7.put('patchMeta', { index: 1, favourite: false, tags: ['Pad, warm', 'pad'] })
    await v7.put('patchMeta', { index: 2, favourite: true, tags: [' , '] })
    await v7.put('patchMeta', { index: 3, favourite: false, tags: [','] })
    await v7.put('patchMeta', { index: 4, favourite: false, tags: ['Bass'] })
    v7.close()

    const v8 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 8) })
    expect(v8.version).toBe(8)
    expect(await v8.get('samples', 'a')).toEqual(record('a', ['Kick', '808']))
    expect(await v8.get('samples', 'b')).toEqual(record('b', ['808', 'Snare']))
    expect(await v8.get('samples', 'c')).toEqual(plain)
    expect((await v8.getAllFromIndex('samples', 'tagKey', '808')).map((r) => r.id)).toEqual([
      'a',
      'b',
    ])
    expect(await v8.getAllFromIndex('samples', 'tagKey', 'kick, 808')).toEqual([])
    expect(await v8.getAll('patchMeta')).toEqual([
      { index: 1, favourite: false, tags: ['Pad', 'warm'] },
      { index: 2, favourite: true, tags: [] },
      { index: 4, favourite: false, tags: ['Bass'] },
    ])
    v8.close()
  })

  it('closes when another tab opens a newer version, so the upgrade is not blocked', async () => {
    const told = vi.fn()
    const stop = databaseOutdated.subscribe(told)
    // Deleting the database closes it too, but leaves nothing newer behind.
    await openWorkspaceDb()
    await deleteDB(DB_NAME)
    expect(databaseOutdated.get()).toBe(false)

    const old = await openWorkspaceDb({ migrations: MIGRATIONS })
    const newer = await openWorkspaceDb({ migrations: [...MIGRATIONS, () => undefined] })
    expect(newer.version).toBe(MIGRATIONS.length + 1)
    expect(databaseOutdated.get()).toBe(true)
    expect(told).toHaveBeenCalledTimes(1)
    stop()
    newer.close()
    old.close()
  })
})

/** One read through each store that opens the database itself. */
const STORES: [string, () => () => Promise<unknown>][] = [
  [
    'IdbSetStore',
    () =>
      (
        (store) => () =>
          store.list()
      )(new IdbSetStore()),
  ],
  [
    'IdbCardSnapshotStore',
    () =>
      (
        (store) => () =>
          store.list('card')
      )(new IdbCardSnapshotStore()),
  ],
  [
    'IdbPatchMetaStore',
    () =>
      (
        (store) => () =>
          store.all()
      )(new IdbPatchMetaStore()),
  ],
  [
    'IdbSampleFavouriteStore',
    () =>
      (
        (store) => () =>
          store.all()
      )(new IdbSampleFavouriteStore()),
  ],
  [
    'OpfsIdbSampleLibrary',
    () =>
      (
        (store) => () =>
          store.list()
      )(new OpfsIdbSampleLibrary()),
  ],
]

const openNewer = () => openWorkspaceDb({ migrations: [...MIGRATIONS, () => undefined] })

describe.each(STORES)('%s connection', (_name, create) => {
  it('opens again after a failed open', async () => {
    const newer = await openNewer()
    newer.close()
    const read = create()
    await expect(read()).rejects.toMatchObject({ code: 'outdated' })
    await deleteDB(DB_NAME)
    await expect(read()).resolves.toEqual([])
  })

  it('asks for a reload once a newer version has upgraded the database', async () => {
    const read = create()
    await read()
    const newer = await openNewer()
    await expect(read()).rejects.toMatchObject({ code: 'outdated' })
    newer.close()
  })
})
