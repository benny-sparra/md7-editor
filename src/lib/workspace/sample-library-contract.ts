/**
 * Behaviour every `SampleLibrary` shares, written once and run against `OpfsIdbSampleLibrary` and
 * `MemorySampleLibrary`, so the fake WP8's hook tests use behaves like the real thing.
 */
import { describe, expect, it } from 'vitest'
import { makeWav, md7Wav } from '@/test/fixtures/wav'
import type { WavInfo } from '@/lib/wav/types'
import { changeSample } from './change-sample'
import { WorkspaceError } from './errors'
import { sha256Hex } from './samples-shared'
import type { SampleLibrary } from './types'

export type MakeSampleLibrary = (options: { now: () => number }) => Promise<SampleLibrary>

const info = (overrides: Partial<WavInfo> = {}): WavInfo => ({
  formatTag: 1,
  extensible: false,
  bitsPerSample: 16,
  channels: 1,
  sampleRate: 48_000,
  frames: 100,
  dataOffset: 44,
  dataBytes: 200,
  fmtBeforeData: true,
  ...overrides,
})

/** An `add` input whose original differs for each `seed`. */
export function sampleInput(
  seed: number,
  overrides: Partial<Parameters<SampleLibrary['add']>[0]> = {},
) {
  return {
    name: `Sample ${seed}`,
    fileName: `sample-${seed}.wav`,
    original: makeWav({ frames: 10 + seed, bitsPerSample: 24 }),
    originalInfo: info({ bitsPerSample: 24, frames: 10 + seed }),
    md7: md7Wav(10 + seed),
    md7Info: info({ frames: 10 + seed }),
    ...overrides,
  }
}

const rejectsWith = async (promise: Promise<unknown>, code: string) => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(WorkspaceError)
  expect((error as WorkspaceError).code).toBe(code)
}

export function describeSampleLibrary(name: string, make: MakeSampleLibrary) {
  describe(`${name} (SampleLibrary contract)`, () => {
    let clock = 1_000
    const now = () => clock++
    const open = () => make({ now })

    it('adds a sample keyed by the SHA-256 of the original', async () => {
      const library = await open()
      const input = sampleInput(1, { tags: [' kick ', 'drums', 'kick', ''], mimeType: 'audio/wav' })
      const sample = await library.add(input)
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input.original.slice()))
      expect(sample).toEqual({
        id: Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(''),
        name: 'Sample 1',
        source: { fileName: 'sample-1.wav', info: input.originalInfo, mimeType: 'audio/wav' },
        md7: {
          info: input.md7Info,
          bytes: input.md7.byteLength,
          sha256: await sha256Hex(input.md7),
        },
        tags: ['kick', 'drums'],
        addedAt: expect.any(Number),
      })
      expect(await library.get(sample.id)).toEqual(sample)
      expect(await library.readMd7(sample.id)).toEqual(input.md7)
      expect(await library.readOriginal(sample.id)).toEqual(input.original)
    })

    it('records the SHA-256 of the MD-7 copy, which card files are matched by', async () => {
      const library = await open()
      const input = sampleInput(3)
      const sample = await library.add(input)
      expect(sample.md7.sha256).toBe(await sha256Hex(md7Wav(13)))
      expect(sample.md7.sha256).not.toBe(sample.id)
      expect((await library.get(sample.id))?.md7.sha256).toBe(sample.md7.sha256)
      expect((await library.list())[0].md7.sha256).toBe(sample.md7.sha256)
    })

    it('keeps an MD-7 hash already stored, and ignores one for a sample that is gone', async () => {
      const library = await open()
      const sample = await library.add(sampleInput(3))
      await library.fillMd7Hash(sample.id, 'other')
      expect((await library.get(sample.id))?.md7.sha256).toBe(sample.md7.sha256)
      await expect(library.fillMd7Hash('missing', 'abc')).resolves.toBeUndefined()
    })

    it('keeps a decoded original with no WAV info', async () => {
      const library = await open()
      const input = sampleInput(2, {
        fileName: 'loop.MP3',
        original: new Uint8Array([0xff, 0xfb, 1, 2, 3]),
        originalInfo: null,
        mimeType: 'audio/mpeg',
      })
      const sample = await library.add(input)
      expect(sample.source).toEqual({ fileName: 'loop.MP3', info: null, mimeType: 'audio/mpeg' })
      expect(await library.readOriginal(sample.id)).toEqual(input.original)
    })

    it('returns the existing record when the same file is imported again', async () => {
      const library = await open()
      const first = await library.add(sampleInput(1))
      const again = await library.add(sampleInput(1, { name: 'Renamed', md7: md7Wav(999) }))
      expect(again).toEqual(first)
      expect(await library.list()).toHaveLength(1)
      expect(await library.readMd7(first.id)).toEqual(md7Wav(11))
    })

    it('keys an edited sample by its MD-7 copy, so edits of one original stay apart', async () => {
      const library = await open()
      const original = md7Wav(50)
      const edit = (seed: number) =>
        sampleInput(seed, {
          original,
          md7: md7Wav(seed),
          derivedFrom: { name: 'Kick', edits: [{ kind: 'reverse' }] },
        })
      const first = await library.add(edit(20))
      const second = await library.add(edit(21))
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', md7Wav(20).slice()))
      expect(first.id).toBe(
        Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(''),
      )
      expect(second.id).not.toBe(first.id)
      expect(first.derivedFrom).toEqual({ name: 'Kick', edits: [{ kind: 'reverse' }] })
      expect(await library.get(first.id)).toEqual(first)
      expect(await library.readOriginal(second.id)).toEqual(original)
    })

    it('lists by name in natural order, filtered by text and tag', async () => {
      const library = await open()
      const ten = await library.add(sampleInput(10, { name: 'Kick 10', tags: ['drums'] }))
      const two = await library.add(sampleInput(2, { name: 'kick 2', tags: ['drums', 'kick'] }))
      const pad = await library.add(sampleInput(3, { name: 'Pad', fileName: 'warm-KICK.wav' }))
      expect(await library.list()).toEqual([two, ten, pad])
      expect(await library.list({ tags: ['drums'] })).toEqual([two, ten])
      expect(await library.list({ tags: ['kick'] })).toEqual([two])
      expect(await library.list({ text: '  KICK ' })).toEqual([two, ten, pad])
      expect(await library.list({ text: 'kick', tags: ['drums'] })).toEqual([two, ten])
      expect(await library.list({ text: 'snare' })).toEqual([])
      expect(await library.list({ tags: ['missing'] })).toEqual([])
      // Search text finds tags too, so a folder name typed into search finds what came from it.
      expect(await library.list({ text: 'DRUM' })).toEqual([two, ten])
      // Every word must match, each anywhere: here one in a tag and one in the name.
      expect(await library.list({ text: 'drums 10' })).toEqual([ten])
      expect(await library.list({ text: 'KICK  drums' })).toEqual([two, ten])
      expect(await library.list({ text: 'kick snare' })).toEqual([])
    })

    it('splits tags at commas on add and update, dropping repeats in any case', async () => {
      const library = await open()
      const sample = await library.add(sampleInput(1, { tags: ['Kick, 808', 'kick', ' , '] }))
      expect(sample.tags).toEqual(['Kick', '808'])
      const updated = await library.update(sample.id, { tags: ['Snare,snare', 'SNARE , Hats'] })
      expect(updated.tags).toEqual(['Snare', 'Hats'])
      expect(await library.get(sample.id)).toEqual(updated)
      expect(await library.list({ tags: ['hats'] })).toEqual([updated])
      expect(await library.list({ tags: ['kick'] })).toEqual([])
    })

    it('updates the name and tags', async () => {
      const library = await open()
      const sample = await library.add(sampleInput(1, { tags: ['a'] }))
      const renamed = await library.update(sample.id, { name: 'Better' })
      expect(renamed).toEqual({ ...sample, name: 'Better' })
      const retagged = await library.update(sample.id, { tags: ['b', ' b', 'c'] })
      expect(retagged).toEqual({ ...sample, name: 'Better', tags: ['b', 'c'] })
      expect(await library.get(sample.id)).toEqual(retagged)
      expect(await library.list({ tags: ['a'] })).toEqual([])
      expect(await library.list({ tags: ['c'] })).toEqual([retagged])
    })

    it('filters by several required tags and excluded ones, without case', async () => {
      const library = await open()
      const kick = await library.add(sampleInput(1, { name: 'Kick', tags: ['808', 'Kick'] }))
      const loop = await library.add(sampleInput(2, { name: 'Loop', tags: ['808', 'loop'] }))
      const hat = await library.add(sampleInput(3, { name: 'Hat', tags: ['909'] }))
      expect(await library.list({ tags: ['808'] })).toEqual([kick, loop])
      expect(await library.list({ tags: ['KICK', '808'] })).toEqual([kick])
      expect(await library.list({ tags: ['808'], notTags: ['Loop'] })).toEqual([kick])
      expect(await library.list({ notTags: ['808'] })).toEqual([hat])
      expect(await library.list({ tags: ['808'], notTags: ['808'] })).toEqual([])
      expect(await library.list({ tags: [], notTags: [] })).toEqual([hat, kick, loop])
    })

    it('stores a tempo and key, filters by them and takes them away again', async () => {
      const library = await open()
      const music = { bpm: 95.5, key: { tonic: 9, minor: true }, oneShot: false }
      const loop = await library.add(sampleInput(1, { name: 'Loop', music }))
      const fast = await library.add(
        sampleInput(2, { name: 'Loud', music: { bpm: 174, key: { tonic: 9 } } }),
      )
      const plain = await library.add(sampleInput(3, { name: 'Plain', music: {} }))
      expect(loop.music).toEqual(music)
      expect(plain).not.toHaveProperty('music')
      expect(await library.get(loop.id)).toEqual(loop)

      expect(await library.list({ bpm: { min: 90, max: 100 } })).toEqual([loop])
      expect(await library.list({ bpm: { min: 95.5 } })).toEqual([loop, fast])
      expect(await library.list({ bpm: { max: 95.4 } })).toEqual([])
      expect(await library.list({ key: { tonic: 9 } })).toEqual([loop, fast])
      expect(await library.list({ key: { tonic: 9, minor: true } })).toEqual([loop])
      expect(await library.list({ key: { tonic: 9, minor: false } })).toEqual([])

      // What's handed out is a copy, down to the key.
      loop.music!.key!.tonic = 0
      expect((await library.get(loop.id))?.music).toEqual(music)

      const changed = await library.update(loop.id, { music: { bpm: 96 } })
      expect(changed.music).toEqual({ bpm: 96 })
      expect((await library.update(loop.id, { name: 'Loop 2' })).music).toEqual({ bpm: 96 })
      expect(await library.update(loop.id, { music: {} })).not.toHaveProperty('music')
    })

    it('stores a role, filters by it and takes it away again', async () => {
      const library = await open()
      const kick = await library.add(sampleInput(1, { name: 'Kick', role: 'kick', tags: ['808'] }))
      const hat = await library.add(sampleInput(2, { name: 'Hat', tags: ['808'] }))
      expect(kick.role).toBe('kick')
      expect(hat.role).toBeUndefined()
      expect(await library.list({ role: 'kick' })).toEqual([kick])
      expect(await library.list({ role: 'none' })).toEqual([hat])
      expect(await library.list({ role: 'kick', tags: ['808'] })).toEqual([kick])
      expect(await library.list({ role: 'snare' })).toEqual([])

      const hatted = await library.update(hat.id, { role: 'closed-hat' })
      expect(hatted).toEqual({ ...hat, role: 'closed-hat' })
      expect(await library.list({ role: 'closed-hat' })).toEqual([hatted])
      const renamed = await library.update(hat.id, { name: 'Hat 1' })
      expect(renamed.role).toBe('closed-hat')

      const cleared = await library.update(hat.id, { role: null })
      expect(cleared).not.toHaveProperty('role')
      expect(await library.list({ role: 'closed-hat' })).toEqual([])
      expect(await library.list({ role: 'none' })).toEqual([cleared])
    })

    it('filters by facets measured from the MD-7 copy', async () => {
      const library = await open()
      const short = await library.add(sampleInput(1, { name: 'Short' }))
      const long = await library.add(
        sampleInput(2, { name: 'Long', md7Info: info({ frames: 96_000, channels: 2 }) }),
      )
      expect(await library.list({ facets: ['one-shot'] })).toEqual([short])
      expect(await library.list({ facets: ['loop'] })).toEqual([long])
      expect(await library.list({ facets: ['stereo'] })).toEqual([long])
      expect(await library.list({ facets: ['mono', 'fits-sampler'] })).toEqual([short])
      expect(await library.list({ facets: ['edited'] })).toEqual([])
    })

    it('keeps the first spelling of a tag given again in another case', async () => {
      const library = await open()
      const sample = await library.add(sampleInput(1, { tags: ['Kick', 'kick', ' KICK', 'drums'] }))
      expect(sample.tags).toEqual(['Kick', 'drums'])
      const retagged = await library.update(sample.id, { tags: [...sample.tags, 'DRUMS', 'Snare'] })
      expect(retagged.tags).toEqual(['Kick', 'drums', 'Snare'])
      expect(await library.list({ tags: ['snare'] })).toEqual([retagged])
    })

    it('keeps every change made at once through changeSample, past one that fails', async () => {
      const library = await open()
      const { id } = await library.add(sampleInput(1, { tags: ['a'], music: { bpm: 90 } }))
      const failure = new Error('bad change')
      const results = await Promise.allSettled([
        changeSample(library, id, ({ music }) => ({ music: { ...music, bpm: 99 } })),
        changeSample(library, id, () => {
          throw failure
        }),
        changeSample(library, id, ({ music }) => ({ music: { ...music, key: { tonic: 9 } } })),
        changeSample(library, id, ({ tags }) => ({ tags: [...tags, 'b'] })),
        changeSample(library, id, ({ tags }) => ({ tags: [...tags, 'c'] })),
      ])
      expect(results[1]).toEqual({ status: 'rejected', reason: failure })
      const stored = await library.get(id)
      expect(stored).toMatchObject({ music: { bpm: 99, key: { tonic: 9 } }, tags: ['a', 'b', 'c'] })
      expect(results[4]).toEqual({ status: 'fulfilled', value: stored })
      expect(await changeSample(library, id, () => null)).toBeUndefined()
      expect(await changeSample(library, 'nope', () => ({ name: 'x' }))).toBeUndefined()
    })

    it('reports a missing sample as not-found', async () => {
      const library = await open()
      expect(await library.get('nope')).toBeUndefined()
      await rejectsWith(library.readMd7('nope'), 'not-found')
      await rejectsWith(library.readOriginal('nope'), 'not-found')
      await rejectsWith(library.update('nope', { name: 'x' }), 'not-found')
    })

    it('removes a sample and its bytes, and removing twice is fine', async () => {
      const library = await open()
      const keep = await library.add(sampleInput(1))
      const gone = await library.add(sampleInput(2))
      await library.remove(gone.id)
      await library.remove(gone.id)
      expect(await library.get(gone.id)).toBeUndefined()
      expect(await library.list()).toEqual([keep])
      await rejectsWith(library.readMd7(gone.id), 'not-found')
      // Importing it again starts afresh.
      const back = await library.add(sampleInput(2))
      expect(back.id).toBe(gone.id)
      expect(await library.readMd7(back.id)).toEqual(md7Wav(12))
    })

    it("doesn't let callers change stored data through what they pass or get", async () => {
      const library = await open()
      const input = sampleInput(1, { tags: ['a'] })
      const sample = await library.add(input)
      input.md7.fill(0)
      input.md7Info.frames = 0
      sample.tags.push('b')
      sample.md7.info.frames = 0
      const bytes = await library.readMd7(sample.id)
      bytes.fill(0)
      const stored = await library.get(sample.id)
      expect(stored?.tags).toEqual(['a'])
      expect(stored?.md7.info.frames).toBe(11)
      expect(await library.readMd7(sample.id)).toEqual(md7Wav(11))
    })

    it('reports storage usage and persistence', async () => {
      const library = await open()
      const usage = await library.usage()
      expect(usage).toEqual({
        used: expect.any(Number),
        quota: expect.any(Number),
        persisted: expect.any(Boolean),
      })
      expect(typeof (await library.requestPersistence())).toBe('boolean')
    })
  })
}
