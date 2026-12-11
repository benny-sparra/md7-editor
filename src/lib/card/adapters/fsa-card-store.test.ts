import { afterEach, describe, expect, it, vi } from 'vitest'
import { CardStoreError } from '@/lib/card/card-store'
import { FsaCardStore, openCardWithPicker, toCardStoreError } from './fsa-card-store'
import { OpfsCardStore } from './opfs-card-store'
import { FakeFileSystem, type FakeFileHandle } from './test/fake-fs-handle'

const domError = (name: string) => new DOMException('test', name)

describe('toCardStoreError', () => {
  it.each([
    ['NotAllowedError', 'not-allowed'],
    ['NotFoundError', 'not-found'],
    ['QuotaExceededError', 'quota'],
    ['TypeMismatchError', 'not-a-file'],
    ['InvalidModificationError', 'unknown'],
    ['SecurityError', 'unknown'],
  ])('maps %s to %s, keeping the cause', (name, code) => {
    const cause = domError(name)
    const error = toCardStoreError(cause, 'a.wav')
    expect(error).toBeInstanceOf(CardStoreError)
    expect(error).toMatchObject({ code, path: 'a.wav', cause })
  })

  it('maps TypeMismatchError to not-a-folder when a folder was wanted', () => {
    expect(toCardStoreError(domError('TypeMismatchError'), 'x', 'not-a-folder').code).toBe(
      'not-a-folder',
    )
  })

  it('passes CardStoreErrors through and maps anything else to unknown', () => {
    const original = new CardStoreError('read-only', 'a')
    expect(toCardStoreError(original)).toBe(original)
    expect(toCardStoreError(new TypeError('boom')).code).toBe('unknown')
    expect(toCardStoreError('nope')).toMatchObject({ code: 'unknown', path: undefined })
    expect(toCardStoreError({ name: 'toString' }).code).toBe('unknown')
  })
})

describe('FsaCardStore', () => {
  const card = () =>
    new FakeFileSystem(
      [
        ['kits/kick.wav', 'kick'],
        ['a.wav', 'a'],
      ],
      { name: 'SDCARD' },
    )

  it('takes its label from the folder and its writability from the permission', async () => {
    const fs = card()
    const store = await FsaCardStore.open(fs.root)
    expect(store).toMatchObject({ label: 'SDCARD', writable: true })
    fs.permission = 'prompt'
    expect((await FsaCardStore.open(fs.root)).writable).toBe(false)
    fs.permission = 'denied'
    expect((await FsaCardStore.open(fs.root)).writable).toBe(false)
  })

  it('treats handles without queryPermission as writable', async () => {
    const { root } = card()
    const bare = Object.assign(Object.create(Object.getPrototypeOf(root) as object), root, {
      queryPermission: undefined,
    }) as typeof root
    expect((await FsaCardStore.open(bare)).writable).toBe(true)
  })

  it.each([
    ['NotAllowedError', 'not-allowed'],
    ['NotFoundError', 'not-found'],
    ['QuotaExceededError', 'quota'],
    ['TypeMismatchError', 'not-a-file'],
    ['NotReadableError', 'unknown'],
  ])('maps %s from the browser to %s', async (name, code) => {
    const fs = card()
    fs.fail('getFile', name)
    const store = await FsaCardStore.open(fs.root)
    const error = await store.read('a.wav').catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code, path: 'a.wav' })
    expect((error as Error).cause).toMatchObject({ name })
  })

  it('maps errors from every operation', async () => {
    const fs = card()
    const store = await FsaCardStore.open(fs.root)
    fs.fail('entries', 'NotAllowedError')
    await expect(store.list()).rejects.toMatchObject({ code: 'not-allowed' })
    const walk = async () => {
      const entries = []
      for await (const entry of store.walk()) entries.push(entry)
      return entries
    }
    await expect(walk()).rejects.toMatchObject({ code: 'not-allowed' })
    fs.clearFailures()
    fs.fail('getDirectoryHandle', 'TypeMismatchError', 'kits')
    await expect(store.list('kits')).rejects.toMatchObject({ code: 'not-a-folder' })
    await expect(store.write('kits/new.wav', 'x')).rejects.toMatchObject({ code: 'not-a-folder' })
    fs.clearFailures()
    fs.fail('getFileHandle', 'NotAllowedError', 'a.wav')
    await expect(store.exists('a.wav')).rejects.toMatchObject({ code: 'not-allowed' })
    fs.clearFailures()
    fs.fail('createWritable', 'QuotaExceededError')
    await expect(store.write('b.wav', 'x')).rejects.toMatchObject({ code: 'quota' })
    fs.clearFailures()
    fs.fail('removeEntry', 'NotAllowedError')
    await expect(store.remove('a.wav')).rejects.toMatchObject({ code: 'not-allowed' })
    fs.clearFailures()
    fs.fail('queryPermission', 'SecurityError')
    await expect(FsaCardStore.open(fs.root)).rejects.toMatchObject({ code: 'unknown' })
  })

  it('walks past system folders the computer will not let it read', async () => {
    const fs = new FakeFileSystem([
      ['.Spotlight-V100/store.db', 'x'],
      ['System Volume Information/guid', 'x'],
      ['a.wav', 'a'],
    ])
    fs.fail('entries', 'NotAllowedError', '.Spotlight-V100')
    const paths = []
    for await (const entry of (await FsaCardStore.open(fs.root)).walk()) paths.push(entry.path)
    expect(paths).toEqual(['a.wav'])
  })

  it('reads ranges without reading the whole file', async () => {
    const fs = new FakeFileSystem([['a.wav', new Uint8Array(1000).fill(5)]])
    const store = await FsaCardStore.open(fs.root)
    const file = await (await fs.root.getFileHandle('a.wav')).getFile()
    const getFile = vi.fn(async () => file)
    vi.spyOn(
      fs.root.children.get('a.wav') as { getFile: () => Promise<File> },
      'getFile',
    ).mockImplementation(getFile)
    const slice = vi.spyOn(file, 'slice')
    const wholeRead = vi.spyOn(file, 'arrayBuffer')
    expect(await store.readRange('a.wav', 10, 4)).toEqual(new Uint8Array(4).fill(5))
    expect(slice).toHaveBeenCalledWith(10, 14)
    expect(wholeRead).not.toHaveBeenCalled()
  })

  it('renames with move() when the browser has it', async () => {
    const fs = new FakeFileSystem([['a.wav', 'a']], { move: true })
    const handle = fs.root.children.get('a.wav') as Required<FakeFileHandle>
    const move = vi.spyOn(handle, 'move')
    await (await FsaCardStore.open(fs.root)).rename('a.wav', 'b.wav')
    expect(move).toHaveBeenCalledOnce()
    expect(fs.peek('b.wav')).toBe('a')
  })
})

describe('OpfsCardStore', () => {
  it('opens, creating, a sub-folder of the OPFS root', async () => {
    const fs = new FakeFileSystem([['other/x.wav', 'x']])
    const store = await OpfsCardStore.openFolder('/cards/demo/', fs.root)
    expect(store).toBeInstanceOf(OpfsCardStore)
    expect(store.label).toBe('demo')
    await store.write('a.wav', 'a')
    expect(fs.peek('cards/demo/a.wav')).toBe('a')
  })

  it('uses navigator.storage.getDirectory() by default', async () => {
    const fs = new FakeFileSystem()
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => fs.root } })
    try {
      await (await OpfsCardStore.openFolder('demo')).write('a.wav', 'a')
    } finally {
      vi.unstubAllGlobals()
    }
    expect(fs.peek('demo/a.wav')).toBe('a')
  })

  it('maps errors', async () => {
    const fs = new FakeFileSystem([['demo', 'a file']])
    await expect(OpfsCardStore.openFolder('demo', fs.root)).rejects.toMatchObject({
      code: 'not-a-folder',
    })
    await expect(OpfsCardStore.openFolder('../x', fs.root)).rejects.toMatchObject({
      code: 'invalid-path',
    })
  })
})

describe('openCardWithPicker', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks for a writable folder and wraps it', async () => {
    const fs = new FakeFileSystem([['a.wav', 'a']], { name: 'MD7' })
    const picker = vi.fn(async () => fs.root)
    vi.stubGlobal('showDirectoryPicker', picker)
    const store = await openCardWithPicker()
    expect(picker).toHaveBeenCalledWith({ mode: 'readwrite', id: 'md7-card' })
    expect(store).toMatchObject({ label: 'MD7', writable: true })
    expect(await store?.exists('a.wav')).toBe(true)
  })

  it('returns null when the user cancels', async () => {
    vi.stubGlobal('showDirectoryPicker', async () => {
      throw domError('AbortError')
    })
    expect(await openCardWithPicker()).toBeNull()
  })

  it('maps other picker errors', async () => {
    vi.stubGlobal('showDirectoryPicker', async () => {
      throw domError('NotAllowedError')
    })
    await expect(openCardWithPicker()).rejects.toMatchObject({ code: 'not-allowed' })
  })

  it('fails with unknown where there is no picker', async () => {
    await expect(openCardWithPicker()).rejects.toMatchObject({ code: 'unknown' })
  })
})
