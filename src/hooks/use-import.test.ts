import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readWavInfo } from '@/lib/wav/read'
import { WorkspaceError } from '@/lib/workspace/errors'
import { bascChunk, makeAiff } from '@/test/fixtures/aiff'
import { acidChunk, makeWav, md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { useImport, type ImportSource } from './use-import'

// jsdom has no Web Audio, so conversion is replaced; its own tests live in `src/lib/wav/`.
const convert = vi.hoisted(() => vi.fn())
vi.mock('@/lib/wav/convert', () => ({ convertToMd7: convert }))

const converted = md7Wav(2400)
const convertedInfo = (() => {
  const result = readWavInfo(converted)
  if (result.status !== 'ok') throw new Error('bad fixture')
  return result.info
})()

const file = (name: string, data: Uint8Array | string, type = ''): ImportSource =>
  new File([typeof data === 'string' ? data : data.slice()], name, { type })

function renderImport(device: FakeDevice = fakeDevice()) {
  const hook = renderHook(() => useImport(), { wrapper: withDevice(device) })
  return { device, ...hook }
}

// Each file is hashed, looked up, converted and stored, which can outlast `waitFor`'s default
// second when the whole suite shares the CPU.
const settle = (result: { current: ReturnType<typeof useImport> }) =>
  waitFor(() => expect(result.current.state.busy).toBe(false), { timeout: 5000 })

/** Makes `library.list` wait until released, until `pass` lets later calls straight through. */
function holdList(library: FakeDevice['library']) {
  const real = library.list.bind(library)
  const held: { resolve: () => void; reject: (failure: Error) => void }[] = []
  let holding = true
  vi.spyOn(library, 'list').mockImplementation(async (query) => {
    if (holding) {
      await new Promise<void>((resolve, reject) => held.push({ resolve, reject }))
    }
    return real(query)
  })
  return {
    pass: () => void (holding = false),
    release: (count = held.length) =>
      act(async () => held.splice(0, count).forEach((gate) => gate.resolve())),
    fail: (failure: Error) => act(async () => held.forEach((gate) => gate.reject(failure))),
  }
}

/** A library holding `kick` and `snare`, listed by the hook. */
async function renderKit() {
  const hook = renderImport()
  act(() =>
    hook.result.current.actions.add([file('kick.wav', md7Wav(10)), file('snare.wav', md7Wav(20))]),
  )
  await settle(hook.result)
  await waitFor(() => expect(hook.result.current.state.samples).toHaveLength(2))
  return hook
}

const names = (result: { current: ReturnType<typeof useImport> }) =>
  result.current.state.samples.map((sample) => sample.name)

beforeEach(() => {
  convert.mockReset()
  convert.mockResolvedValue({ status: 'ok', bytes: converted, info: convertedInfo })
})

describe('useImport', () => {
  it('stores a WAV the MD-7 can already play byte for byte', async () => {
    const { result, device } = renderImport()
    const original = md7Wav(4800, 2, 44_100)
    act(() => result.current.actions.add([file('Loop 1.wav', original, 'audio/wav')]))
    await settle(result)
    const [item] = result.current.state.items
    expect(item).toMatchObject({ fileName: 'Loop 1.wav', status: 'done', copied: true })
    expect(item.sample).toMatchObject({ name: 'Loop 1', md7: { info: { sampleRate: 44_100 } } })
    expect(await device.library.readMd7(item.sample?.id ?? '')).toEqual(original)
    expect(convert).not.toHaveBeenCalled()
    expect(result.current.state.samples.map((sample) => sample.name)).toEqual(['Loop 1'])
  })

  it('converts anything else, and playable WAVs when asked', async () => {
    const { result, device } = renderImport()
    const float = makeWav({ formatTag: 3, bitsPerSample: 32, frames: 100 })
    act(() =>
      result.current.actions.add([file('pad.wav', float), file('beat.mp3', 'ID3', 'audio/mpeg')]),
    )
    await settle(result)
    act(() =>
      result.current.actions.add([file('ok.wav', md7Wav(100))], {
        convertPlayable: true,
        mono: true,
        tags: ['drums'],
      }),
    )
    await settle(result)
    expect(result.current.state.items.map((item) => [item.status, item.copied])).toEqual([
      ['done', false],
      ['done', false],
      ['done', false],
    ])
    expect(convert).toHaveBeenCalledTimes(3)
    expect(convert.mock.calls[2][1]).toMatchObject({ mono: true })
    const beat = result.current.state.items[1].sample
    expect(beat?.source).toEqual({ fileName: 'beat.mp3', info: null, mimeType: 'audio/mpeg' })
    expect(await device.library.readMd7(beat?.id ?? '')).toEqual(converted)
    expect(result.current.state.items[2].sample?.tags).toEqual(['drums'])
  })

  it('reports conversion failures per file and carries on', async () => {
    convert.mockResolvedValueOnce({ status: 'error', code: 'decode-failed' })
    const { result } = renderImport()
    act(() => result.current.actions.add([file('bad.ogg', 'xx'), file('good.wav', md7Wav(10))]))
    await settle(result)
    expect(result.current.state.items).toMatchObject([
      { status: 'error', error: 'convert.decode-failed' },
      { status: 'done' },
    ])
    expect(result.current.state.progress).toEqual({ finished: 2, total: 2 })
  })

  it('reports a full workspace', async () => {
    const { result } = renderImport(fakeDevice({ quota: 1000 }))
    act(() => result.current.actions.add([file('big.wav', md7Wav(48_000))]))
    await settle(result)
    expect(result.current.state.items[0]).toMatchObject({
      status: 'error',
      error: 'workspace.quota',
    })
  })

  it('shows progress while the queue runs, and clears finished items', async () => {
    let release = () => {}
    convert.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 'ok', bytes: converted, info: convertedInfo })
        }),
    )
    const { result } = renderImport()
    act(() => result.current.actions.add([file('a.mp3', 'a'), file('b.wav', md7Wav(10))]))
    await waitFor(() => expect(result.current.state.items[0].status).toBe('converting'))
    expect(result.current.state).toMatchObject({
      busy: true,
      progress: { finished: 0, total: 2 },
    })
    expect(result.current.state.items[1].status).toBe('queued')
    // 'converting' is set before the file is read and hashed, so wait for the conversion itself.
    await waitFor(() => expect(convert).toHaveBeenCalled())
    act(() => release())
    await settle(result)
    act(() => result.current.actions.clearFinished())
    expect(result.current.state.items).toEqual([])
    expect(result.current.state.samples).toHaveLength(2)
  })

  it('searches and removes library samples', async () => {
    const { result } = renderImport()
    act(() =>
      result.current.actions.add([file('Kick.wav', md7Wav(10)), file('Snare.wav', md7Wav(20))]),
    )
    await settle(result)
    await waitFor(() => expect(result.current.state.samples).toHaveLength(2))
    act(() => result.current.actions.setQuery({ text: 'kick' }))
    await waitFor(() => expect(result.current.state.samples).toHaveLength(1))
    const [kick] = result.current.state.samples
    await act(() => result.current.actions.removeSample(kick.id))
    expect(result.current.state.samples).toEqual([])
  })

  it('reports a library that cannot be read', async () => {
    const device = fakeDevice()
    vi.spyOn(device.library, 'list').mockRejectedValue(new WorkspaceError('unavailable'))
    const { result } = renderImport(device)
    await waitFor(() => expect(result.current.state.error).toBe('workspace.unavailable'))
    vi.spyOn(device.library, 'remove').mockRejectedValue(new WorkspaceError('not-found'))
    let ok = true
    await act(async () => {
      ok = await result.current.actions.removeSample('x')
    })
    expect(ok).toBe(false)
    expect(result.current.state.error).toBe('workspace.not-found')
  })

  it('tags each file with the batch tags and the folders it sat in', async () => {
    const { result } = renderImport()
    const inFolder = (path: string, bytes: Uint8Array): ImportSource => {
      const source = file(path.slice(path.lastIndexOf('/') + 1), bytes)
      return { name: source.name, path, arrayBuffer: () => source.arrayBuffer() }
    }
    act(() =>
      result.current.actions.add(
        [inFolder('Kits/808/Kick.wav', md7Wav(10)), inFolder('Kits/909/Kick.wav', md7Wav(20))],
        { tags: ['drums', ' Kits'], folderTags: true },
      ),
    )
    expect(result.current.state.items.map((item) => item.tags)).toEqual([
      ['drums', 'Kits', '808'],
      ['drums', 'Kits', '909'],
    ])
    await settle(result)
    expect(result.current.state.items.map((item) => item.sample?.tags)).toEqual([
      ['drums', 'Kits', '808'],
      ['drums', 'Kits', '909'],
    ])
    expect(result.current.state.tags).toEqual([
      { tag: '808', count: 1 },
      { tag: '909', count: 1 },
      { tag: 'drums', count: 2 },
      { tag: 'Kits', count: 2 },
    ])
    // The faceted counts follow the query, each ignoring its own tag.
    act(() => result.current.actions.setQuery({ tags: ['808'] }))
    await waitFor(() =>
      expect(result.current.state.facets).toEqual([
        { tag: '808', count: 1 },
        { tag: '909', count: 0 },
        { tag: 'drums', count: 1 },
        { tag: 'Kits', count: 1 },
      ]),
    )
    expect(result.current.state.tags.map(({ count }) => count)).toEqual([1, 1, 2, 2])
    act(() => result.current.actions.setQuery({}))

    act(() =>
      result.current.actions.add([inFolder('Loops/a.wav', md7Wav(30))], { folderTags: false }),
    )
    await settle(result)
    expect(result.current.state.items[2].sample?.tags).toEqual([])
  })

  it('says when a file is already in the library, and adds the new tags to it', async () => {
    const { result, device } = renderImport()
    const add = vi.spyOn(device.library, 'add')
    act(() => result.current.actions.add([file('pad.mp3', 'PAD')], { tags: ['pads'] }))
    await settle(result)
    act(() =>
      result.current.actions.add([file('Pad copy.mp3', 'PAD'), file('new.mp3', 'NEW')], {
        tags: ['warm'],
      }),
    )
    await settle(result)
    const [first, again, fresh] = result.current.state.items
    expect(again).toMatchObject({ fileName: 'Pad copy.mp3', status: 'duplicate' })
    expect(again.sample).toMatchObject({
      id: first.sample?.id,
      name: 'pad',
      tags: ['pads', 'warm'],
    })
    expect(fresh.status).toBe('done')
    // The copy was neither converted nor stored again.
    expect(convert).toHaveBeenCalledTimes(2)
    expect(add).toHaveBeenCalledTimes(2)
    expect(result.current.state.progress).toEqual({ finished: 3, total: 3 })
    expect((await device.library.get(first.sample?.id ?? ''))?.tags).toEqual(['pads', 'warm'])
  })

  it('gives each file the role its name or folder suggests, when asked', async () => {
    const { result, device } = renderImport()
    const inFolder = (path: string, bytes: Uint8Array): ImportSource => {
      const source = file(path.slice(path.lastIndexOf('/') + 1), bytes)
      return { name: source.name, path, arrayBuffer: () => source.arrayBuffer() }
    }
    act(() =>
      result.current.actions.add(
        [
          inFolder('808/Kick 1.wav', md7Wav(10)),
          inFolder('808/Snares/014.wav', md7Wav(20)),
          inFolder('808/thing.wav', md7Wav(30)),
        ],
        { folderTags: true, suggestRoles: true },
      ),
    )
    expect(result.current.state.items.map((item) => item.role)).toEqual([
      'kick',
      'snare',
      undefined,
    ])
    await settle(result)
    expect(result.current.state.items.map((item) => item.sample?.role)).toEqual([
      'kick',
      'snare',
      undefined,
    ])
    expect(result.current.state.roles).toMatchObject({ kick: 1, snare: 1, none: 1 })
    expect(result.current.state.facetCounts['one-shot']).toBe(3)

    // Off, a new file gets none; a file already in the library gets one only if it has none.
    act(() =>
      result.current.actions.add(
        [inFolder('Kicks/new.wav', md7Wav(40)), inFolder('Claps/again.wav', md7Wav(30))],
        { suggestRoles: false },
      ),
    )
    await settle(result)
    expect(result.current.state.items[3].sample?.role).toBeUndefined()
    act(() =>
      result.current.actions.add(
        [inFolder('Claps/again.wav', md7Wav(30)), inFolder('Claps/Kick 1.wav', md7Wav(10))],
        { suggestRoles: true },
      ),
    )
    await settle(result)
    expect(result.current.state.items[5].sample?.role).toBe('clap')
    expect(result.current.state.items[6].sample?.role).toBe('kick')
    const all = await device.library.list()
    expect(all.find((sample) => sample.name === 'thing')?.role).toBe('clap')
  })

  it('takes the tempo and key from the file, then from its name', async () => {
    const { result } = renderImport()
    // Two bars at 120 BPM: 4 seconds.
    const loop = { frames: 32_000, sampleRate: 8000 }
    act(() =>
      result.current.actions.add([
        file('A_100bpm_Cm.wav', makeWav({ chunks: [acidChunk({ bpm: 93.5, root: 57 })] })),
        file('B_120_F#m.wav', makeWav(loop)),
        file('C_130.wav', makeWav({ ...loop, frames: 32_001 })),
        file(
          'D.aif',
          makeAiff({
            samples: [new Float32Array(16_000)],
            sampleRate: 8000,
            chunks: [bascChunk({ beats: 3, root: 50, scale: 1 })],
          }),
        ),
        file('E.wav', makeWav({ chunks: [acidChunk({ bpm: NaN, flags: 0xffff_ffff })] })),
      ]),
    )
    await settle(result)
    expect(result.current.state.items.map(({ status, sample }) => [status, sample?.music])).toEqual(
      [
        ['done', { bpm: 93.5, key: { tonic: 9 }, oneShot: false }],
        ['done', { bpm: 120, key: { tonic: 6, minor: true } }],
        ['done', undefined],
        ['done', { bpm: 90, key: { tonic: 2, minor: true }, oneShot: false }],
        ['done', undefined],
      ],
    )
    await waitFor(() =>
      expect(result.current.state.keys).toEqual([
        { key: { tonic: 2 }, count: 1 },
        { key: { tonic: 2, minor: true }, count: 1 },
        { key: { tonic: 6 }, count: 1 },
        { key: { tonic: 6, minor: true }, count: 1 },
        { key: { tonic: 9 }, count: 1 },
      ]),
    )
    act(() => result.current.actions.setQuery({ bpm: { min: 90, max: 100 } }))
    await waitFor(() => expect(names(result)).toEqual(['A_100bpm_Cm', 'D']))
  })

  it('sets a tempo and key by hand, which importing the file again leaves alone', async () => {
    const { result, device } = renderImport()
    const bytes = makeWav({ chunks: [acidChunk({ bpm: 93.5, root: 57 })] })
    const add = () => act(() => result.current.actions.add([file('Loop.wav', bytes)]))
    add()
    await settle(result)
    const id = result.current.state.items[0].sample!.id
    const change = async (next: Parameters<typeof result.current.actions.setMusic>[1]) => {
      await act(async () => {
        expect(await result.current.actions.setMusic(id, next)).toBe(true)
      })
      return (await device.library.get(id))?.music
    }
    expect(await change({ bpm: 187 })).toEqual({ bpm: 187, key: { tonic: 9 }, oneShot: false })
    expect(await change({ key: null })).toEqual({ bpm: 187, oneShot: false })
    add()
    await settle(result)
    expect(result.current.state.items[1]).toMatchObject({ status: 'duplicate' })
    expect((await device.library.get(id))?.music).toEqual({
      bpm: 187,
      key: { tonic: 9 },
      oneShot: false,
    })
    await act(async () => {
      expect(await result.current.actions.setMusic('gone', { bpm: 100 })).toBe(false)
    })
  })

  describe('several changes to one sample at once', () => {
    async function renderKick() {
      const { result, device } = renderImport()
      const bytes = makeWav({ chunks: [acidChunk({ bpm: 93.5, root: 57 })] })
      act(() => result.current.actions.add([file('Kick.wav', bytes)], { tags: ['a', 'b', 'c'] }))
      await settle(result)
      const id = result.current.state.items[0].sample!.id
      return { id, actions: result.current.actions, stored: () => device.library.get(id) }
    }

    it('keeps both a tempo and a key', async () => {
      const { id, actions, stored } = await renderKick()
      await act(async () => {
        await Promise.all([
          actions.setMusic(id, { bpm: 99 }),
          actions.setMusic(id, { key: { tonic: 9, minor: true } }),
        ])
      })
      expect((await stored())?.music).toEqual({
        bpm: 99,
        key: { tonic: 9, minor: true },
        oneShot: false,
      })
    })

    it('keeps every tag added and taken off', async () => {
      const { id, actions, stored } = await renderKick()
      await act(async () => {
        await Promise.all([
          actions.tagSamples([id], 'a', false),
          actions.tagSamples([id], 'b', false),
          actions.tagSamples([id], 'd', true),
        ])
      })
      expect((await stored())?.tags).toEqual(['c', 'd'])
    })

    it('ends on the last role chosen', async () => {
      const { id, actions, stored } = await renderKick()
      await act(async () => {
        await Promise.all([actions.setRole([id], 'tom'), actions.setRole([id], null)])
      })
      expect(await stored()).not.toHaveProperty('role')
    })

    it('keeps a role set by hand while the suggested ones are accepted', async () => {
      const { id, actions, stored } = await renderKick()
      await act(async () => {
        await Promise.all([actions.setRole([id], 'tom'), actions.acceptSuggestedRoles()])
      })
      expect((await stored())?.role).toBe('tom')
    })
  })

  it('sets and clears roles, and accepts the suggested ones', async () => {
    const { result, device } = renderImport()
    act(() =>
      result.current.actions.add([
        file('Kick.wav', md7Wav(10)),
        file('Snare.wav', md7Wav(20)),
        file('014.wav', md7Wav(30)),
      ]),
    )
    await settle(result)
    const ids = Object.fromEntries(
      result.current.state.items.map((item) => [item.fileName, item.sample?.id ?? '']),
    )
    expect(result.current.state.roles.none).toBe(3)

    let changed = 0
    await act(async () => {
      changed = await result.current.actions.setRole([ids['014.wav']], 'perc')
    })
    expect(changed).toBe(1)
    expect((await device.library.get(ids['014.wav']))?.role).toBe('perc')

    await act(async () => {
      changed = await result.current.actions.acceptSuggestedRoles([ids['Kick.wav']])
    })
    expect(changed).toBe(1)
    await act(async () => {
      changed = await result.current.actions.acceptSuggestedRoles()
    })
    // Only the snare was left with a suggestion and no role.
    expect(changed).toBe(1)
    expect(result.current.state.roles).toMatchObject({ kick: 1, snare: 1, perc: 1, none: 0 })

    await act(async () => {
      changed = await result.current.actions.setRole([ids['Kick.wav'], ids['Snare.wav']], null)
    })
    expect(changed).toBe(2)
    await act(async () => {
      changed = await result.current.actions.setRole([ids['Kick.wav']], null)
    })
    expect(changed).toBe(0)
    act(() => result.current.actions.setQuery({ role: 'none' }))
    await waitFor(() =>
      expect(result.current.state.samples.map((sample) => sample.name)).toEqual(['Kick', 'Snare']),
    )
  })

  it('tags, untags and removes several samples at once', async () => {
    const { result } = renderImport()
    act(() =>
      result.current.actions.add(
        [file('a.wav', md7Wav(10)), file('b.wav', md7Wav(20)), file('c.wav', md7Wav(30))],
        { tags: ['old'] },
      ),
    )
    await settle(result)
    await waitFor(() => expect(result.current.state.samples).toHaveLength(3))
    const [a, b, c] = result.current.state.samples
    let count = 0
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id, b.id], ' kit ', true)
    })
    expect(count).toBe(2)
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id, b.id, c.id], 'KIT', true)
    })
    // Tags compare without case, so only c gains it, spelled as the library already spells it.
    expect(count).toBe(1)
    expect(result.current.state.tags).toEqual([
      { tag: 'kit', count: 3 },
      { tag: 'old', count: 3 },
    ])
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id, b.id, c.id], 'Old', false)
    })
    expect(count).toBe(3)
    expect(result.current.state.samples.map((sample) => sample.tags)).toEqual([
      ['kit'],
      ['kit'],
      ['kit'],
    ])
    await act(async () => {
      count = await result.current.actions.removeSamples([a.id, c.id])
    })
    expect(count).toBe(2)
    expect(result.current.state.samples.map((sample) => sample.id)).toEqual([b.id])
  })

  it('reads several tags at commas when tagging and untagging', async () => {
    const { result } = renderImport()
    act(() =>
      result.current.actions.add([file('a.wav', md7Wav(10)), file('b.wav', md7Wav(20))], {
        tags: ['Kick'],
      }),
    )
    await settle(result)
    await waitFor(() => expect(result.current.state.samples).toHaveLength(2))
    const [a, b] = result.current.state.samples
    let count = 0
    // `kick` is already there as `Kick`, so only `808` and `drums` are new.
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id], 'kick, 808,drums', true)
    })
    expect(count).toBe(1)
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id, b.id], 'KICK, ', true)
    })
    expect(count).toBe(0)
    expect(result.current.state.samples.map((sample) => sample.tags)).toEqual([
      ['Kick', '808', 'drums'],
      ['Kick'],
    ])
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id, b.id], 'DRUMS, kick', false)
    })
    expect(count).toBe(2)
    expect(result.current.state.samples.map((sample) => sample.tags)).toEqual([['808'], []])
    await act(async () => {
      count = await result.current.actions.tagSamples([a.id], ' , ', true)
    })
    expect(count).toBe(0)
  })

  it('stops a bulk removal at the first failure and says why', async () => {
    const { result, device } = renderImport()
    act(() => result.current.actions.add([file('a.wav', md7Wav(10)), file('b.wav', md7Wav(20))]))
    await settle(result)
    await waitFor(() => expect(result.current.state.samples).toHaveLength(2))
    const ids = result.current.state.samples.map((sample) => sample.id)
    const remove = device.library.remove.bind(device.library)
    vi.spyOn(device.library, 'remove')
      .mockImplementationOnce(remove)
      .mockRejectedValueOnce(new WorkspaceError('unavailable'))
    let count = 0
    await act(async () => {
      count = await result.current.actions.removeSamples(ids)
    })
    expect(count).toBe(1)
    expect(result.current.state.error).toBe('workspace.unavailable')
  })

  it('keeps the newest search when an older one finishes last', async () => {
    const { result, device } = await renderKit()
    const list = holdList(device.library)
    act(() => result.current.actions.setQuery({ text: 'k' }))
    list.pass()
    await act(async () => result.current.actions.setQuery({ text: 'snare' }))
    await list.release()
    expect(result.current.state.query).toEqual({ text: 'snare' })
    expect(names(result)).toEqual(['snare'])
    expect(result.current.state.total).toBe(2)
  })

  it('shows no error when an older search fails late', async () => {
    const { result, device } = await renderKit()
    const list = holdList(device.library)
    act(() => result.current.actions.setQuery({ text: 'k' }))
    list.pass()
    await act(async () => result.current.actions.setQuery({ text: 'snare' }))
    await list.fail(new WorkspaceError('unavailable'))
    expect(result.current.state.error).toBeNull()
    expect(names(result)).toEqual(['snare'])
  })

  it('reads the library once for each query change', async () => {
    const { result, device } = await renderKit()
    const spy = vi.spyOn(device.library, 'list')
    await act(async () => result.current.actions.setQuery({ text: 'kick' }))
    expect(names(result)).toEqual(['kick'])
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('resolves a superseded refresh only once the newer one has landed', async () => {
    const { result, device } = await renderKit()
    const list = holdList(device.library)
    let resolved = false
    act(() => void result.current.actions.refresh().then(() => (resolved = true)))
    act(() => result.current.actions.setQuery({ text: 'snare' }))
    await list.release(1)
    expect(resolved).toBe(false)
    await list.release()
    expect(resolved).toBe(true)
    expect(names(result)).toEqual(['snare'])
  })

  it('keeps the current search when an action started before it finishes', async () => {
    const { result } = await renderKit()
    const { removeSample } = result.current.actions
    const kick = result.current.state.samples[0]
    await act(async () => result.current.actions.setQuery({ text: 'kick' }))
    await act(() => removeSample(kick.id))
    expect(names(result)).toEqual([])
    expect(result.current.state.total).toBe(1)
  })

  it('ignores an empty drop', () => {
    const { result } = renderImport()
    act(() => result.current.actions.add([]))
    expect(result.current.state.items).toEqual([])
  })
})
