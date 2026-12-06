import { describe, expect, it } from 'vitest'
import { WorkspaceError } from '@/lib/workspace/errors'
import { MemoryLibraryFavouriteStore } from './fake-device'

describe('MemoryLibraryFavouriteStore', () => {
  it('stars and unstars library voices by id', async () => {
    const store = new MemoryLibraryFavouriteStore()
    expect(await store.all()).toEqual([])
    await store.set('amy-01:3', true)
    await store.set('fm1-pads:31', true)
    await store.set('amy-01:3', true)
    await store.set('fm1-pads:31', false)
    await store.set('amy-02:0', false)
    expect(await store.all()).toEqual(['amy-01:3'])
  })

  it('fails with the code it is told to', async () => {
    const store = new MemoryLibraryFavouriteStore()
    store.failWith = 'quota'
    await expect(store.set('amy-01:3', true)).rejects.toMatchObject({ code: 'quota' })
    await expect(store.all()).rejects.toBeInstanceOf(WorkspaceError)
  })
})
