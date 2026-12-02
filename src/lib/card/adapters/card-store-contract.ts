/**
 * Behaviour every `CardStore` shares, written once and run against each implementation. It
 * follows `MemoryCardStore`, the reference behaviour, and its tests.
 */
import { describe, expect, it } from 'vitest'
import type { CardEntry, CardStore } from '@/lib/card/card-store'

export type MakeCardStore = (
  files: [string, Uint8Array | string][],
  options?: { writable?: boolean },
) => Promise<CardStore>

const bytes = (...values: number[]) => new Uint8Array(values)
const text = (data: Uint8Array) => new TextDecoder().decode(data)

async function paths(iterable: AsyncIterable<CardEntry>) {
  const result: string[] = []
  for await (const entry of iterable) result.push(entry.path)
  return result
}

export function describeCardStore(name: string, makeStore: MakeCardStore) {
  describe(`${name} (CardStore contract)`, () => {
    it('lists children in natural order, dot-files and folders included', async () => {
      const store = await makeStore([
        ['b.wav', bytes(1)],
        ['kits/kick.wav', bytes(1, 2)],
        ['a.wav', bytes(1, 2, 3)],
        ['.hidden', 'x'],
      ])
      expect(await store.list()).toEqual([
        { path: 'b.wav', kind: 'file', size: 1 },
        { path: 'kits', kind: 'dir' },
        { path: 'a.wav', kind: 'file', size: 3 },
        { path: '.hidden', kind: 'file', size: 1 },
      ])
      expect(await store.list('kits')).toEqual([{ path: 'kits/kick.wav', kind: 'file', size: 2 }])
      expect(await store.list('/kits/')).toEqual(await store.list('kits'))
    })

    it('walks the tree depth first, parents before children', async () => {
      const store = await makeStore([
        ['kits/808/kick.wav', bytes(1)],
        ['root.wav', bytes(1)],
        ['kits/snare.wav', bytes(1)],
      ])
      expect(await paths(store.walk())).toEqual([
        'kits',
        'kits/808',
        'kits/808/kick.wav',
        'kits/snare.wav',
        'root.wav',
      ])
    })

    it('says whether paths exist', async () => {
      const store = await makeStore([['kits/kick.wav', bytes(1)]])
      expect(await store.exists('')).toBe(true)
      expect(await store.exists('kits')).toBe(true)
      expect(await store.exists('kits/kick.wav')).toBe(true)
      expect(await store.exists('kits/snare.wav')).toBe(false)
      expect(await store.exists('kits/kick.wav/x')).toBe(false)
      expect(await store.exists('nope/x')).toBe(false)
    })

    it('reads whole files and ranges, returning copies', async () => {
      const store = await makeStore([['a.wav', bytes(0, 1, 2, 3, 4)]])
      expect(await store.readRange('a.wav', 1, 2)).toEqual(bytes(1, 2))
      expect(await store.readRange('a.wav', 3, 100)).toEqual(bytes(3, 4))
      expect(await store.readRange('a.wav', 10, 4)).toEqual(bytes())
      const copy = await store.read('a.wav')
      copy[0] = 99
      expect((await store.read('a.wav'))[0]).toBe(0)
    })

    it('writes strings and bytes, replacing files in place and creating folders', async () => {
      const store = await makeStore([
        ['load_info.json', '{}'],
        ['z.wav', bytes(1)],
      ])
      const data = bytes(7, 8)
      await store.write('load_info.json', '{"version":3}')
      await store.write('new/deep/file.wav', data)
      data[0] = 0
      expect(text(await store.read('load_info.json'))).toBe('{"version":3}')
      expect(await store.read('new/deep/file.wav')).toEqual(bytes(7, 8))
      expect((await store.list()).map((entry) => entry.path)).toEqual([
        'load_info.json',
        'z.wav',
        'new',
      ])
      expect(await store.exists('new/deep')).toBe(true)
    })

    it('renames over an existing file, as the atomic manifest save needs', async () => {
      const store = await makeStore([
        ['load_info.json', 'old'],
        ['load_info.json.tmp', 'new'],
      ])
      await store.rename('load_info.json.tmp', 'load_info.json')
      expect(text(await store.read('load_info.json'))).toBe('new')
      expect(await store.exists('load_info.json.tmp')).toBe(false)
      expect(await store.list()).toEqual([{ path: 'load_info.json', kind: 'file', size: 3 }])
    })

    it('renames into a new folder', async () => {
      const store = await makeStore([['a.wav', bytes(1, 2)]])
      await store.rename('a.wav', 'kits/b.wav')
      expect(await store.exists('a.wav')).toBe(false)
      expect(await store.read('kits/b.wav')).toEqual(bytes(1, 2))
    })

    it('removes files and whole folders', async () => {
      const store = await makeStore([
        ['kits/808/kick.wav', bytes(1)],
        ['kits/snare.wav', bytes(1)],
        ['keep.wav', bytes(1)],
      ])
      await store.remove('kits/snare.wav')
      expect(await store.exists('kits/snare.wav')).toBe(false)
      await store.remove('kits')
      expect(await paths(store.walk())).toEqual(['keep.wav'])
    })

    it('reports typed errors', async () => {
      const store = await makeStore([['kits/kick.wav', bytes(1)]])
      await expect(store.read('missing.wav')).rejects.toMatchObject({ code: 'not-found' })
      await expect(store.read('nope/missing.wav')).rejects.toMatchObject({ code: 'not-found' })
      await expect(store.read('kits')).rejects.toMatchObject({ code: 'not-a-file' })
      await expect(store.readRange('kits', 0, 4)).rejects.toMatchObject({ code: 'not-a-file' })
      await expect(store.list('nope')).rejects.toMatchObject({ code: 'not-found' })
      await expect(store.list('kits/kick.wav')).rejects.toMatchObject({ code: 'not-a-folder' })
      await expect(store.write('kits', bytes(1))).rejects.toMatchObject({ code: 'not-a-file' })
      await expect(store.write('', bytes(1))).rejects.toMatchObject({ code: 'not-a-file' })
      await expect(store.write('kits/kick.wav/x', bytes(1))).rejects.toMatchObject({
        code: 'not-a-folder',
      })
      await expect(store.remove('nope')).rejects.toMatchObject({ code: 'not-found' })
      await expect(store.rename('nope', 'x')).rejects.toMatchObject({ code: 'not-found' })
      await expect(store.rename('kits', 'x')).rejects.toMatchObject({ code: 'not-a-file' })
      await expect(store.rename('kits/kick.wav', 'kits')).rejects.toMatchObject({
        code: 'not-a-file',
      })
      await expect(store.read('../escape')).rejects.toMatchObject({ code: 'invalid-path' })
      await expect(store.write('a/../../b', 'x')).rejects.toMatchObject({ code: 'invalid-path' })
    })

    it('refuses changes when read-only', async () => {
      const store = await makeStore([['a.wav', bytes(1)]], { writable: false })
      expect(store.writable).toBe(false)
      expect(await store.read('a.wav')).toEqual(bytes(1))
      await expect(store.write('b.wav', bytes(1))).rejects.toMatchObject({ code: 'read-only' })
      await expect(store.remove('a.wav')).rejects.toMatchObject({ code: 'read-only' })
      await expect(store.rename('a.wav', 'b.wav')).rejects.toMatchObject({ code: 'read-only' })
      expect(await store.exists('a.wav')).toBe(true)
    })
  })
}
