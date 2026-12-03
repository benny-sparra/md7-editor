import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { DB_NAME, MIGRATIONS, openWorkspaceDb, type Migration, type SampleRecord } from './db'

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

describe('openWorkspaceDb', () => {
  it(`creates ${DB_NAME} with the samples, cardSnapshots, patchMeta and sampleFavourites stores`, async () => {
    const db = await openWorkspaceDb()
    expect(db.name).toBe('md7-editor')
    expect(db.version).toBe(MIGRATIONS.length)
    expect([...db.objectStoreNames].sort()).toEqual([
      'cardSnapshots',
      'patchMeta',
      'sampleFavourites',
      'samples',
    ])
    const tx = db.transaction('samples')
    expect([...tx.store.indexNames].sort()).toEqual(['name', 'tag'])
    expect(db.transaction('cardSnapshots').store.keyPath).toEqual(['cardLabel', 'manifestHash'])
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
    await v1.put('patchMeta', { index: 3, favourite: true, note: '' })
    v1.close()

    const current = await openWorkspaceDb()
    expect(current.objectStoreNames.contains('sampleFavourites')).toBe(true)
    expect(await current.get('patchMeta', 3)).toEqual({ index: 3, favourite: true, note: '' })
    current.close()
  })

  it('upgrades a v1 database, running only the newer migrations and keeping its data', async () => {
    const v1 = await openWorkspaceDb({ migrations: MIGRATIONS.slice(0, 1) })
    expect(v1.version).toBe(1)
    await v1.put('samples', record('a', ['drums']))
    await v1.put('patchMeta', { index: 3, favourite: true, note: '' })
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
    expect(await upgraded.get('patchMeta', 3)).toEqual({ index: 3, favourite: true, note: '' })
    upgraded.close()
  })

  it('closes when another tab opens a newer version, so the upgrade is not blocked', async () => {
    const old = await openWorkspaceDb({ migrations: MIGRATIONS })
    const newer = await openWorkspaceDb({ migrations: [...MIGRATIONS, () => undefined] })
    expect(newer.version).toBe(MIGRATIONS.length + 1)
    newer.close()
    old.close()
  })
})
