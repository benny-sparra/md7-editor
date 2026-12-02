import { describe, expect, it } from 'vitest'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import type { CardEntry } from '@/lib/card/card-store'

const bytes = (...values: number[]) => new Uint8Array(values)
const text = (data: Uint8Array) => new TextDecoder().decode(data)

async function collect(iterable: AsyncIterable<CardEntry>) {
  const entries: CardEntry[] = []
  for await (const entry of iterable) entries.push(entry)
  return entries
}

describe('MemoryCardStore', () => {
  it('lists children in insertion order, folders where they first appear', async () => {
    const store = new MemoryCardStore([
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
  })

  it('walks the tree depth first, parents before children', async () => {
    const store = new MemoryCardStore([
      ['kits/808/kick.wav', bytes(1)],
      ['root.wav', bytes(1)],
      ['kits/snare.wav', bytes(1)],
    ])
    expect((await collect(store.walk())).map((entry) => entry.path)).toEqual([
      'kits',
      'kits/808',
      'kits/808/kick.wav',
      'kits/snare.wav',
      'root.wav',
    ])
  })

  it('reads whole files and ranges, returning copies', async () => {
    const store = new MemoryCardStore([['a.wav', bytes(0, 1, 2, 3, 4)]])
    expect(await store.readRange('a.wav', 1, 2)).toEqual(bytes(1, 2))
    expect(await store.readRange('a.wav', 3, 100)).toEqual(bytes(3, 4))
    const copy = await store.read('a.wav')
    copy[0] = 99
    expect((await store.read('a.wav'))[0]).toBe(0)
  })

  it('writes strings and bytes, replacing files in place and creating folders', async () => {
    const store = new MemoryCardStore([
      ['load_info.json', '{}'],
      ['z.wav', bytes(1)],
    ])
    await store.write('load_info.json', '{"version":3}')
    await store.write('new/deep/file.wav', bytes(7))
    expect(text(await store.read('load_info.json'))).toBe('{"version":3}')
    expect((await store.list()).map((entry) => entry.path)).toEqual([
      'load_info.json',
      'z.wav',
      'new',
    ])
    expect(await store.exists('new/deep')).toBe(true)
  })

  it('renames over an existing file, as the atomic manifest save needs', async () => {
    const store = new MemoryCardStore([
      ['load_info.json', 'old'],
      ['load_info.json.tmp', 'new'],
    ])
    await store.rename('load_info.json.tmp', 'load_info.json')
    expect(text(await store.read('load_info.json'))).toBe('new')
    expect(await store.exists('load_info.json.tmp')).toBe(false)
  })

  it('removes files and whole folders', async () => {
    const store = new MemoryCardStore([
      ['kits/808/kick.wav', bytes(1)],
      ['kits/snare.wav', bytes(1)],
      ['keep.wav', bytes(1)],
    ])
    await store.remove('kits/snare.wav')
    expect(await store.exists('kits/snare.wav')).toBe(false)
    await store.remove('kits')
    expect((await collect(store.walk())).map((entry) => entry.path)).toEqual(['keep.wav'])
  })

  it('reports typed errors', async () => {
    const store = new MemoryCardStore([['kits/kick.wav', bytes(1)]])
    await expect(store.read('missing.wav')).rejects.toMatchObject({ code: 'not-found' })
    await expect(store.read('kits')).rejects.toMatchObject({ code: 'not-a-file' })
    await expect(store.list('kits/kick.wav')).rejects.toMatchObject({ code: 'not-a-folder' })
    await expect(store.write('kits', bytes(1))).rejects.toMatchObject({ code: 'not-a-file' })
    await expect(store.write('kits/kick.wav/x', bytes(1))).rejects.toMatchObject({
      code: 'not-a-folder',
    })
    await expect(store.remove('nope')).rejects.toMatchObject({ code: 'not-found' })
    await expect(store.read('../escape')).rejects.toMatchObject({ code: 'invalid-path' })
  })

  it('refuses changes when read-only', async () => {
    const store = new MemoryCardStore([['a.wav', bytes(1)]], { writable: false })
    await expect(store.write('b.wav', bytes(1))).rejects.toMatchObject({ code: 'read-only' })
    await expect(store.remove('a.wav')).rejects.toMatchObject({ code: 'read-only' })
    await expect(store.rename('a.wav', 'b.wav')).rejects.toMatchObject({ code: 'read-only' })
  })
})
