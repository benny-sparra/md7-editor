/**
 * Behaviour every `SetStore` shares, written once and run against `IdbSetStore` and
 * `MemorySetStore`, so the fake that hook and component tests use behaves like the real thing.
 */
import { describe, expect, it, vi } from 'vitest'
import { MemorySampleLibrary } from '@/lib/workspace/memory-sample-library'
import { sampleInput } from '@/lib/workspace/sample-library-contract'
import { emptySet, typicalSet } from '@/test/fixtures/sets'
import { SET_VERSION_LIMIT, type SetStore } from './types'

export type MakeSetStore = (options: { now: () => number }) => Promise<SetStore>

export function describeSetStore(name: string, make: MakeSetStore) {
  describe(`${name} (SetStore contract)`, () => {
    const open = () => {
      let clock = 1_000
      return make({ now: () => clock++ })
    }

    it('saves, gets and lists Sets, most recently updated first', async () => {
      const sets = await open()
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

    it('lists Sets updated at the same time by id', async () => {
      const sets = await open()
      await sets.put(emptySet({ id: 'c' }))
      await sets.put(emptySet({ id: 'a' }))
      await sets.put(emptySet({ id: 'b' }))
      expect((await sets.list()).map((set) => set.id)).toEqual(['a', 'b', 'c'])
    })

    it('stores a whole Set, origin and last apply included, and returns nothing extra', async () => {
      const sets = await open()
      const { set } = await typicalSet()
      const applied = {
        ...set,
        origin: { kind: 'copy' as const, setId: 'other' },
        applied: { cardLabel: 'MD7', at: 5, manifestHash: 'abc' },
      }
      await sets.put(applied)
      expect(await sets.get(set.id)).toStrictEqual(applied)
      expect(await sets.list()).toStrictEqual([applied])
    })

    it("doesn't let callers change stored Sets through what they pass or get", async () => {
      const sets = await open()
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

    it(`keeps a version for each save, newest first, capped at ${SET_VERSION_LIMIT}`, async () => {
      const sets = await open()
      for (let index = 0; index < SET_VERSION_LIMIT + 5; index++) {
        await sets.put(
          emptySet({ name: `Save ${index}`, files: { [`f${index}.wav`]: `s${index}` } }),
        )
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

    it("keeps each Set's versions apart", async () => {
      const sets = await open()
      await sets.put(emptySet({ id: 'a' }))
      await sets.put(emptySet({ id: 'b' }))
      await sets.put(emptySet({ id: 'a', name: 'Again' }))
      expect((await sets.versions('a')).map((version) => version.setId)).toEqual(['a', 'a'])
      expect(await sets.versions('b')).toHaveLength(1)
      await sets.remove('a')
      expect(await sets.versions('b')).toHaveLength(1)
    })

    it('reports which Sets use a Library sample', async () => {
      const sets = await open()
      const { set } = await typicalSet()
      const kick = set.files['kits/808/kick.wav']
      await sets.put(set)
      await sets.put({ ...set, id: 'copy', origin: { kind: 'copy', setId: set.id }, updatedAt: 1 })
      await sets.put(emptySet())
      expect(await sets.usedBy(kick)).toEqual([set.id, 'copy'])
      expect(await sets.usedBy('unused')).toEqual([])
      // A sample that leaves the Set no longer counts.
      const { ['kits/808/kick.wav']: _kick, ...rest } = set.files
      await sets.put({ ...set, files: rest })
      expect(await sets.usedBy(kick)).toEqual(['copy'])
    })

    it('lists a Set once when it uses a sample at several paths', async () => {
      const sets = await open()
      await sets.put(emptySet({ files: { 'a.wav': 'same', 'b.wav': 'same' } }))
      expect(await sets.usedBy('same')).toEqual(['set-empty'])
    })

    it('removes a Set and its versions, and leaves the Library alone', async () => {
      const sets = await open()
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
      const sets = await open()
      const listener = vi.fn<() => void>()
      const twice = vi.fn<() => void>()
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
      await sets.get('set-empty')
      await sets.versions('set-empty')
      await sets.usedBy('x')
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
      const sets = await open()
      await sets.put(emptySet({ files: { 'a.wav': sample.id } }))
      expect(await sets.usedBy(sample.id)).toEqual(['set-empty'])
    })
  })
}
