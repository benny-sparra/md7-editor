import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readWavInfo } from '@/lib/wav/read'
import { WorkspaceError } from '@/lib/workspace/errors'
import { makeWav, md7Wav } from '@/test/fixtures/wav'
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

const settle = (result: { current: ReturnType<typeof useImport> }) =>
  waitFor(() => expect(result.current.state.busy).toBe(false))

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

  it('ignores an empty drop', () => {
    const { result } = renderImport()
    act(() => result.current.actions.add([]))
    expect(result.current.state.items).toEqual([])
  })
})
