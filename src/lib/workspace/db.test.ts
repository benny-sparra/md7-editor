import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { DB_NAME, MIGRATIONS, openWorkspaceDb, type Migration, type SampleRecord } from './db'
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
})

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
    expect([...tx.store.indexNames].sort()).toEqual(['name', 'tag'])
    expect(db.transaction('cardSnapshots').store.keyPath).toEqual(['cardLabel', 'manifestHash'])
    expect([...db.transaction('sets').store.indexNames].sort()).toEqual(['bySample', 'byUpdated'])
    expect(db.transaction('sets').store.index('bySample').multiEntry).toBe(true)
    expect(db.transaction('setVersions').store.keyPath).toEqual(['setId', 'savedAt'])
    expect([...db.transaction('setVersions').store.indexNames]).toEqual(['bySet'])
    db.close()
  })

  it('finds samples by any of their tags', async () => {
    const db = await openWorkspaceDb()
    await db.put('samples', record('a', ['drums', 'kick']))
    await db.put('samples', record('b', ['drums']))
    expect((await db.getAllFromIndex('samples', 'tag', 'drums')).map((r) => r.id)).toEqual([
      'a',
      'b',
    ])
    expect((await db.getAllFromIndex('samples', 'tag', 'kick')).map((r) => r.id)).toEqual(['a'])
    db.close()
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
    const sample = record('a', ['drums'])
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
    await v1.put('samples', record('a', ['drums']))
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

    const v4 = await openWorkspaceDb()
    expect(v4.version).toBe(4)
    expect(await v4.getAll('patchMeta')).toEqual([
      { index: 1, favourite: false, tags: ['warm pad'] },
      { index: 2, favourite: true, tags: ['Bass', 'lead'] },
      { index: 3, favourite: true, tags: [] },
    ])
    v4.close()
  })

  it('closes when another tab opens a newer version, so the upgrade is not blocked', async () => {
    const old = await openWorkspaceDb({ migrations: MIGRATIONS })
    const newer = await openWorkspaceDb({ migrations: [...MIGRATIONS, () => undefined] })
    expect(newer.version).toBe(MIGRATIONS.length + 1)
    newer.close()
    old.close()
  })
})
