import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeFileSystem } from '@/lib/card/adapters/test/fake-fs-handle'
import { openWorkspaceDb, type WorkspaceDb } from './db'
import { WorkspaceError } from './errors'
import { MemorySampleLibrary } from './memory-sample-library'
import { OpfsIdbSampleLibrary } from './sample-library'
import { describeSampleLibrary, sampleInput } from './sample-library-contract'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

describeSampleLibrary('MemorySampleLibrary', async ({ now }) => new MemorySampleLibrary({ now }))

describeSampleLibrary('OpfsIdbSampleLibrary', async ({ now }) => {
  return new OpfsIdbSampleLibrary({ root: new FakeFileSystem().root, storage: undefined, now })
})

const sampleDir = (fs: FakeFileSystem, id: string) =>
  fs.root.children.get('samples')
    ? (fs.root.children.get('samples') as typeof fs.root).children.get(id)
    : undefined

describe('OpfsIdbSampleLibrary', () => {
  let fs: FakeFileSystem
  let db: Promise<WorkspaceDb>
  let library: OpfsIdbSampleLibrary

  beforeEach(() => {
    fs = new FakeFileSystem()
    db = openWorkspaceDb()
    library = new OpfsIdbSampleLibrary({ root: fs.root, db, storage: undefined })
  })

  it('stores bytes in OPFS under samples/<hash>/ and only metadata in IndexedDB', async () => {
    const input = sampleInput(1, { fileName: 'Kick.WAV' })
    const sample = await library.add(input)
    const dir = sampleDir(fs, sample.id) as typeof fs.root
    expect([...dir.children.keys()]).toEqual(['original.wav', 'md7.wav'])
    const record = await (await db).get('samples', sample.id)
    expect(record?.files).toEqual({ original: 'original.wav', md7: 'md7.wav' })
    expect(Object.values(record ?? {}).some((value) => value instanceof Uint8Array)).toBe(false)
  })

  it('names an original without a usable extension original.bin', async () => {
    const sample = await library.add(sampleInput(1, { fileName: 'take one' }))
    expect([...(sampleDir(fs, sample.id) as typeof fs.root).children.keys()]).toContain(
      'original.bin',
    )
  })

  it('fills in the MD-7 hash of a sample stored before it existed', async () => {
    const sample = await library.add(sampleInput(1))
    const record = (await (await db).get('samples', sample.id))!
    delete record.md7.sha256
    await (await db).put('samples', record)
    expect((await library.get(sample.id))?.md7.sha256).toBeUndefined()

    await library.fillMd7Hash(sample.id, 'abc')
    expect((await library.get(sample.id))?.md7.sha256).toBe('abc')
  })

  it('remove() clears the record and the folder', async () => {
    const sample = await library.add(sampleInput(1))
    await library.remove(sample.id)
    expect(await (await db).get('samples', sample.id)).toBeUndefined()
    expect(sampleDir(fs, sample.id)).toBeUndefined()
  })

  it('leaves nothing behind when a file write fails', async () => {
    fs.fail('write', 'QuotaExceededError', 'md7.wav')
    const error = await library.add(sampleInput(1)).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(WorkspaceError)
    expect((error as WorkspaceError).code).toBe('quota')
    expect(await library.list()).toEqual([])
    expect((fs.root.children.get('samples') as typeof fs.root).children.size).toBe(0)

    fs.clearFailures()
    const sample = await library.add(sampleInput(1))
    expect(await library.readMd7(sample.id)).toEqual(sampleInput(1).md7)
  })

  it('removes the files when the record write fails', async () => {
    const open = await db
    vi.spyOn(open, 'add').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'))
    const error = await library.add(sampleInput(1)).catch((reason: unknown) => reason)
    expect((error as WorkspaceError).code).toBe('quota')
    expect(await library.list()).toEqual([])
    expect((fs.root.children.get('samples') as typeof fs.root).children.size).toBe(0)
  })

  it('sweepOrphans() deletes folders without a record', async () => {
    const kept = await library.add(sampleInput(1))
    const orphan = new FakeFileSystem([['samples/abc/md7.wav', 'x']]).root.children.get('samples')
    const samples = fs.root.children.get('samples') as typeof fs.root
    samples.children.set('abc', (orphan as typeof fs.root).children.get('abc') as typeof fs.root)
    expect(await library.sweepOrphans()).toEqual(['abc'])
    expect([...samples.children.keys()]).toEqual([kept.id])
  })

  it('reports usage from navigator.storage and asks for persistence', async () => {
    const storage = {
      estimate: vi.fn(async () => ({ usage: 1234, quota: 99_999 })),
      persisted: vi.fn(async () => true),
      persist: vi.fn(async () => true),
    }
    const withStorage = new OpfsIdbSampleLibrary({ root: fs.root, db, storage })
    expect(await withStorage.usage()).toEqual({ used: 1234, quota: 99_999, persisted: true })
    expect(await withStorage.requestPersistence()).toBe(true)
    expect(storage.persist).toHaveBeenCalledOnce()
  })

  it('copes with the storage API being missing or failing', async () => {
    expect(await library.usage()).toEqual({ used: 0, quota: 0, persisted: false })
    expect(await library.requestPersistence()).toBe(false)
    const broken = new OpfsIdbSampleLibrary({
      root: fs.root,
      db,
      storage: {
        estimate: () => Promise.reject(new Error('no')),
        persist: () => Promise.reject(new Error('no')),
      },
    })
    expect(await broken.usage()).toEqual({ used: 0, quota: 0, persisted: false })
    expect(await broken.requestPersistence()).toBe(false)
  })

  it('reports OPFS being unavailable', async () => {
    const noOpfs = new OpfsIdbSampleLibrary({
      root: () => Promise.reject(new DOMException('no', 'SecurityError')),
      db,
      storage: undefined,
    })
    const error = await noOpfs.add(sampleInput(1)).catch((reason: unknown) => reason)
    expect((error as WorkspaceError).code).toBe('unavailable')
    expect(await noOpfs.list()).toEqual([])
  })
})

describe('MemorySampleLibrary', () => {
  it('counts held bytes against its quota and refuses imports over it', async () => {
    const input = sampleInput(1)
    const size = input.original.byteLength + input.md7.byteLength
    const library = new MemorySampleLibrary({ quota: size })
    await library.add(input)
    expect(await library.usage()).toEqual({ used: size, quota: size, persisted: false })
    const error = await library.add(sampleInput(2)).catch((reason: unknown) => reason)
    expect((error as WorkspaceError).code).toBe('quota')
    expect(await library.requestPersistence()).toBe(true)
    expect((await library.usage()).persisted).toBe(true)
  })
})
