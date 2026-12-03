import { describe, expect, it, vi } from 'vitest'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { sampleInput } from '@/lib/workspace/sample-library-contract'
import { emptySet, typicalSet } from '@/test/fixtures/sets'
import { MemorySetStore } from './memory-set-store'
import { SET_VERSION_LIMIT } from './types'

function store() {
  let clock = 1_000
  return new MemorySetStore({ now: () => clock++ })
}

describe('MemorySetStore', () => {
  it('saves, gets and lists Sets, most recently updated first', async () => {
    const sets = store()
    const older = emptySet({ id: 'a', name: 'Older', updatedAt: 10 })
    const newer = emptySet({ id: 'b', name: 'Newer', updatedAt: 20 })
    await sets.put(older)
    await sets.put(newer)
    expect(await sets.get('a')).toEqual(older)
    expect(await sets.get('missing')).toBeUndefined()
    expect((await sets.list()).map((set) => set.id)).toEqual(['b', 'a'])
    await sets.put({ ...older, updatedAt: 30 })
    expect((await sets.list()).map((set) => set.id)).toEqual(['a', 'b'])
  })

  it("doesn't let callers change stored Sets through what they pass or get", async () => {
    const sets = store()
    const set = emptySet()
    await sets.put(set)
    set.name = 'Changed'
    set.info.kit[0] = 258
    const got = await sets.get(set.id)
    got!.files['kick.wav'] = 'x'
    const stored = await sets.get(set.id)
    expect(stored?.name).toBe('Empty')
    expect(stored?.info.kit[0]).toBe(65_535)
    expect(stored?.files).toEqual({})
    ;(await sets.versions(set.id))[0].info.kit[0] = 258
    expect((await sets.versions(set.id))[0].info.kit[0]).toBe(65_535)
  })

  it('keeps a version for each save, newest first, capped at 20', async () => {
    const sets = store()
    for (let index = 0; index < SET_VERSION_LIMIT + 5; index++) {
      await sets.put(emptySet({ name: `Save ${index}`, files: { [`f${index}.wav`]: `s${index}` } }))
    }
    const versions = await sets.versions('set-empty')
    expect(versions).toHaveLength(SET_VERSION_LIMIT)
    expect(versions[0]).toEqual({
      setId: 'set-empty',
      savedAt: 1_024,
      info: emptySet().info,
      files: { 'f24.wav': 's24' },
    })
    expect(versions.at(-1)?.files).toEqual({ 'f5.wav': 's5' })
    const savedAt = versions.map((version) => version.savedAt)
    expect(savedAt).toEqual(savedAt.toSorted((a, b) => b - a))
    expect(await sets.versions('missing')).toEqual([])
  })

  it('reports which Sets use a Library sample', async () => {
    const sets = store()
    const { set } = await typicalSet()
    const kick = set.files['kits/808/kick.wav']
    await sets.put(set)
    await sets.put({ ...set, id: 'copy', origin: { kind: 'copy', setId: set.id }, updatedAt: 1 })
    await sets.put(emptySet())
    expect(await sets.usedBy(kick)).toEqual([set.id, 'copy'])
    expect(await sets.usedBy('unused')).toEqual([])
  })

  it('removes a Set and its versions, and leaves the Library alone', async () => {
    const sets = store()
    const { set, library } = await typicalSet()
    const before = await library.list()
    await sets.put(set)
    await sets.put({ ...set, name: 'Renamed' })
    await sets.remove(set.id)
    await sets.remove(set.id)
    expect(await sets.get(set.id)).toBeUndefined()
    expect(await sets.list()).toEqual([])
    expect(await sets.versions(set.id)).toEqual([])
    expect(await sets.usedBy(set.files['kits/808/kick.wav'])).toEqual([])
    expect(await library.list()).toEqual(before)
    // Saving it again starts a fresh history.
    await sets.put(set)
    expect(await sets.versions(set.id)).toHaveLength(1)
  })

  it('calls subscribers after each change until they unsubscribe', async () => {
    const sets = store()
    const listener = vi.fn()
    const twice = vi.fn()
    const stop = sets.subscribe(listener)
    const stopFirst = sets.subscribe(twice)
    sets.subscribe(twice)
    await sets.put(emptySet())
    expect(listener).toHaveBeenCalledTimes(1)
    expect(twice).toHaveBeenCalledTimes(2)
    await sets.remove('set-empty')
    expect(listener).toHaveBeenCalledTimes(2)
    // Removing a Set that isn't there changes nothing.
    await sets.remove('set-empty')
    expect(listener).toHaveBeenCalledTimes(2)
    // Reads don't notify.
    await sets.list()
    await sets.versions('set-empty')
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    stopFirst()
    await sets.put(emptySet())
    expect(listener).toHaveBeenCalledTimes(2)
    expect(twice).toHaveBeenCalledTimes(5)
  })

  it('uses samples from any library, keyed by id', async () => {
    const library = new MemorySampleLibrary()
    const sample = await library.add(sampleInput(1))
    const sets = store()
    await sets.put(emptySet({ files: { 'a.wav': sample.id } }))
    expect(await sets.usedBy(sample.id)).toEqual(['set-empty'])
  })
})
