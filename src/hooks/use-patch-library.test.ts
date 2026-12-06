import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { LIBRARY_BANKS, LIBRARY_VOICES } from '@/lib/patches/library/catalog'
import { decodeDx7BankSysex, decodeDx7VoiceSysex } from '@/lib/patches/sysex'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { syxFileName, usePatchLibrary } from './use-patch-library'

// The bank files are read from disk (Vitest runs from the repository root). The app's tsconfig has
// no Node types, hence the declaration.
declare const process: {
  getBuiltinModule(id: 'node:fs'): { readFileSync(path: string): Uint8Array }
}
const readFile = (path: string) =>
  new Uint8Array(process.getBuiltinModule('node:fs').readFileSync(path))

/** A fetch that serves `public/`, as the dev server does. */
const servePublic = () =>
  vi.fn(async (url: string) => {
    try {
      return new Response(readFile(`public${url}`))
    } catch {
      return new Response('missing', { status: 404 })
    }
  })

async function renderLibrary(
  device: FakeDevice = fakeDevice(),
  fetch: (url: string) => Promise<Response> = servePublic(),
) {
  const hook = renderHook(() => usePatchLibrary({ fetch }), { wrapper: withDevice(device) })
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'))
  return { device, fetch, ...hook }
}

const ids = (rows: readonly { entry: { id: string } }[]) => rows.map((row) => row.entry.id)

describe('usePatchLibrary', () => {
  it('lists every catalog voice with its bank, without fetching a bank', async () => {
    const { result, fetch } = await renderLibrary()
    const { state } = result.current
    expect(state.total).toBe(LIBRARY_VOICES.length)
    expect(ids(state.results)).toEqual(LIBRARY_VOICES.map((voice) => voice.id))
    expect(state.results[0]).toMatchObject({ bank: { id: 'aquanode-1' }, favourite: false })
    expect(state.groups.map((group) => group.id)).toEqual(['aquanode', 'amy'])
    expect(state.banks).toHaveLength(LIBRARY_BANKS.length)
    expect(state.sizes.get('amy')! + state.sizes.get('aquanode')!).toBe(LIBRARY_VOICES.length)
    expect(state.sizes.get('amy-01')).toBe(32)
    expect(state.sizes.get('aquanode-2')).toBe(
      LIBRARY_VOICES.filter((voice) => voice.bank === 'aquanode-2').length,
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('searches by name and filters by group, bank and fit', async () => {
    const { result } = await renderLibrary()
    act(() => result.current.actions.setQuery('bass'))
    const bass = result.current.state.results
    expect(bass.length).toBeGreaterThan(0)
    for (const row of bass) expect(row.entry.name.toLowerCase()).toContain('bass')

    act(() => result.current.actions.setGroup('amy'))
    expect(result.current.state.results.every((row) => row.bank.group === 'amy')).toBe(true)
    expect(result.current.state.results.length).toBeLessThan(bass.length)

    act(() => {
      result.current.actions.setQuery('')
      result.current.actions.setBank('amy-03')
    })
    expect(result.current.state.results.every((row) => row.entry.bank === 'amy-03')).toBe(true)

    // A group the bank isn't in drops the bank filter.
    act(() => result.current.actions.setGroup('aquanode'))
    expect(result.current.state.bank).toBeNull()
    const aquanode = new Set(
      LIBRARY_BANKS.filter((bank) => bank.group === 'aquanode').map((bank) => bank.id),
    )
    expect(result.current.state.results).toHaveLength(
      LIBRARY_VOICES.filter((voice) => aquanode.has(voice.bank)).length,
    )

    act(() => {
      result.current.actions.setGroup(null)
      result.current.actions.setFitWithin([])
    })
    expect(result.current.state.results.length).toBe(
      LIBRARY_VOICES.filter((voice) => voice.fit.length === 0).length,
    )
    for (const row of result.current.state.results) expect(row.entry.fit).toEqual([])
  })

  it('loads, toggles and stores favourites, and lists only them on request', async () => {
    const device = fakeDevice()
    device.libraryFavourites.items.add('amy-01:3')
    const { result } = await renderLibrary(device)
    await waitFor(() => expect(result.current.state.favourites.has('amy-01:3')).toBe(true))

    let ok = false
    await act(async () => {
      ok = await result.current.actions.toggleFavourite('aquanode-1:0')
    })
    expect(ok).toBe(true)
    expect([...device.libraryFavourites.items].toSorted()).toEqual(['amy-01:3', 'aquanode-1:0'])

    act(() => result.current.actions.setFavouritesOnly(true))
    expect(ids(result.current.state.results)).toEqual(['aquanode-1:0', 'amy-01:3'])
    expect(result.current.state.results.every((row) => row.favourite)).toBe(true)

    await act(() => result.current.actions.toggleFavourite('amy-01:3'))
    expect(ids(result.current.state.results)).toEqual(['aquanode-1:0'])
    expect(device.libraryFavourites.items.has('amy-01:3')).toBe(false)
  })

  it('reports favourites that cannot be read or stored, keeping the old value', async () => {
    const device = fakeDevice()
    device.libraryFavourites.failWith = 'unavailable'
    const { result } = await renderLibrary(device)
    await waitFor(() => expect(result.current.state.error).toBe('workspace.unavailable'))

    device.libraryFavourites.failWith = 'quota'
    let ok = true
    await act(async () => {
      ok = await result.current.actions.toggleFavourite('aquanode-1:0')
    })
    expect(ok).toBe(false)
    expect(result.current.state.error).toBe('workspace.quota')
    expect(result.current.state.favourites.has('aquanode-1:0')).toBe(false)
  })

  it('opens a voice by fetching its bank once', async () => {
    const { result, fetch } = await renderLibrary()
    await act(() => result.current.actions.openVoice('amy-01:10'))
    const { open } = result.current.state
    expect(open).toMatchObject({
      status: 'ready',
      entry: { id: 'amy-01:10' },
      bank: { id: 'amy-01' },
      group: { id: 'amy' },
      voiceExportBlocked: null,
    })
    const bytes = readFile('public/patch-library/amy/amy-01.syx')
    expect(open?.status === 'ready' && open.voice).toEqual(decodeDx7BankSysex(bytes).voices[10])
    expect(fetch).toHaveBeenCalledWith('/patch-library/amy/amy-01.syx')

    await act(() => result.current.actions.openVoice('amy-01:11'))
    await act(() => result.current.actions.exportBank('amy-01'))
    expect(fetch).toHaveBeenCalledTimes(1)

    act(() => result.current.actions.closeVoice())
    expect(result.current.state.open).toBeNull()
  })

  it('shows the voice asked for last when an earlier bank loads later', async () => {
    let release = () => {}
    const slow = new Promise<void>((resolve) => (release = resolve))
    const serve = servePublic()
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('amy-01')) await slow
      return serve(url)
    })
    const { result } = await renderLibrary(fakeDevice(), fetch)
    let first: Promise<void> = Promise.resolve()
    act(() => {
      first = result.current.actions.openVoice('amy-01:0')
    })
    expect(result.current.state.open).toMatchObject({
      status: 'loading',
      entry: { id: 'amy-01:0' },
    })
    await act(() => result.current.actions.openVoice('amy-02:0'))
    release()
    await act(() => first)
    expect(result.current.state.open).toMatchObject({ status: 'ready', entry: { id: 'amy-02:0' } })
  })

  it('reports a bank that fails to load as a code, and tries again next time', async () => {
    let online = false
    const serve = servePublic()
    const fetch = vi.fn(async (url: string) =>
      online ? serve(url) : new Response('down', { status: 503 }),
    )
    const { result } = await renderLibrary(fakeDevice(), fetch)
    await act(() => result.current.actions.openVoice('aquanode-2:0'))
    expect(result.current.state.open).toMatchObject({ status: 'error', code: 'library.fetch' })
    expect(result.current.state.error).toBe('library.fetch')

    online = true
    await act(() => result.current.actions.openVoice('aquanode-2:0'))
    expect(result.current.state.open).toMatchObject({ status: 'ready' })
    expect(result.current.state.error).toBeNull()
  })

  it('refuses a voice the catalog lacks', async () => {
    const { result, fetch } = await renderLibrary()
    await act(() => result.current.actions.openVoice('nope:1'))
    expect(result.current.state.open).toBeNull()
    expect(result.current.state.error).toBe('library.unknown-voice')
    expect(await result.current.actions.exportVoice('amy-01:40')).toEqual({
      ok: false,
      code: 'library.unknown-voice',
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('exports a voice as a single-voice dump named after it', async () => {
    const { result } = await renderLibrary()
    const entry = LIBRARY_VOICES.find((voice) => voice.id === 'amy-01:10')!
    let exported: Awaited<ReturnType<typeof result.current.actions.exportVoice>> | undefined
    await act(async () => {
      exported = await result.current.actions.exportVoice(entry.id)
    })
    if (!exported?.ok) throw new Error('export failed')
    expect(exported.fileName).toBe(`${entry.name}.syx`)
    const bytes = readFile('public/patch-library/amy/amy-01.syx')
    expect(decodeDx7VoiceSysex(exported.bytes).voice).toMatchObject({
      name: decodeDx7BankSysex(bytes).voices[10].name,
      algorithm: decodeDx7BankSysex(bytes).voices[10].algorithm,
    })
  })

  it('exports a bank as its original file', async () => {
    const { result } = await renderLibrary()
    let exported: Awaited<ReturnType<typeof result.current.actions.exportBank>> | undefined
    await act(async () => {
      exported = await result.current.actions.exportBank('amy-01')
    })
    expect(exported).toEqual({
      ok: true,
      bytes: readFile('public/patch-library/amy/amy-01.syx'),
      fileName: 'AMY 01.syx',
    })
  })

  it('marks a voice beyond the DX7 data sheet as unexportable on its own', async () => {
    const { result } = await renderLibrary()
    await act(() => result.current.actions.openVoice('aquanode-2:18'))
    expect(result.current.state.open).toMatchObject({
      status: 'ready',
      voiceExportBlocked: 'library.out-of-range',
    })
    expect(await result.current.actions.exportVoice('aquanode-2:18')).toEqual({
      ok: false,
      code: 'library.out-of-range',
    })
    // Its bank still exports.
    expect(await result.current.actions.exportBank('aquanode-2')).toMatchObject({ ok: true })
  })

  it('makes a file name safe from a hostile name', () => {
    expect(syxFileName('E.PIANO 1', 'x')).toBe('E.PIANO 1.syx')
    expect(syxFileName('../../etc/passwd', 'x')).toBe('etc-passwd.syx')
    expect(syxFileName('a/b\\c:d*e?<f>|\u0000', 'x')).toBe('a-b-c-d-e-f-.syx')
    expect(syxFileName(' ..\u0000:* ', 'aquanode-1-3')).toBe('aquanode-1-3.syx')
    expect(syxFileName('x'.repeat(200), 'y')).toBe(`${'x'.repeat(60)}.syx`)
  })
})
