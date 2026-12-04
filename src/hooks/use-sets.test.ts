import { act, renderHook, waitFor } from '@testing-library/react'
import { unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MANIFEST_PATH } from '@/lib/card/types'
import { WorkspaceError } from '@/lib/workspace/errors'
import { emptySet, typicalSet } from '@/test/fixtures/sets'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { forgetActiveSet } from './test/set-harness'
import { ACTIVE_SET_KEY, useSets } from './use-sets'

async function renderSets(device: FakeDevice = fakeDevice()) {
  const hook = renderHook(() => useSets(), { wrapper: withDevice(device) })
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'))
  return { device, ...hook }
}

beforeEach(forgetActiveSet)

describe('useSets', () => {
  it('starts with no Sets and none active', async () => {
    const { result } = await renderSets()
    expect(result.current.state).toMatchObject({ sets: [], activeId: null, active: null })
  })

  it('makes the most recently updated Set active when none is remembered', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet({ id: 'old', updatedAt: 1 }))
    await device.sets.put(emptySet({ id: 'new', updatedAt: 2 }))
    const { result } = await renderSets(device)
    await waitFor(() => expect(result.current.state.activeId).toBe('new'))
    expect(result.current.state.sets.map((set) => set.id)).toEqual(['new', 'old'])
    expect(result.current.state.active?.id).toBe('new')
  })

  it('remembers the active Set between visits', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet({ id: 'a', updatedAt: 2 }))
    await device.sets.put(emptySet({ id: 'b', updatedAt: 1 }))
    const first = await renderSets(device)
    act(() => first.result.current.actions.select('b'))
    expect(localStorage.getItem(ACTIVE_SET_KEY)).toBe('b')
    first.unmount()

    const second = await renderSets(device)
    expect(second.result.current.state.activeId).toBe('b')
  })

  it('creates an empty Set, selects it and asks to keep storage for the first one', async () => {
    const device = fakeDevice()
    const persist = vi.spyOn(device.library, 'requestPersistence')
    const { result } = await renderSets(device)
    let id: string | null = null
    await act(async () => {
      id = await result.current.actions.create('Live')
    })
    expect(id).not.toBeNull()
    await waitFor(() => expect(result.current.state.active?.name).toBe('Live'))
    expect(result.current.state.activeId).toBe(id)
    expect(result.current.state.active).toMatchObject({ origin: { kind: 'new' }, files: {} })
    expect(result.current.state.active?.info.slots).toEqual([])
    expect(persist).toHaveBeenCalledTimes(1)

    await act(() => result.current.actions.create('Studio'))
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('duplicates, renames and deletes a Set, leaving the Library alone', async () => {
    const device = fakeDevice()
    const { set } = await typicalSet(device.library)
    await device.sets.put(set)
    const { result } = await renderSets(device)
    let copy: string | null = null
    await act(async () => {
      copy = await result.current.actions.duplicate(set.id, 'Copy of Typical')
    })
    await waitFor(() => expect(result.current.state.sets).toHaveLength(2))
    expect(result.current.state.activeId).toBe(copy)
    expect(result.current.state.active).toMatchObject({
      name: 'Copy of Typical',
      origin: { kind: 'copy', setId: set.id },
      files: set.files,
      info: set.info,
    })

    await act(() => result.current.actions.rename(set.id, 'Main'))
    await waitFor(() =>
      expect(result.current.state.sets.find((item) => item.id === set.id)?.name).toBe('Main'),
    )

    const sample = set.files['kits/808/kick.wav']
    expect(await result.current.actions.usedBy(sample)).toEqual(
      expect.arrayContaining([copy, set.id]),
    )

    await act(() => result.current.actions.remove(copy!))
    await waitFor(() => expect(result.current.state.sets).toHaveLength(1))
    // The deleted Set was active, so the one left takes over.
    await waitFor(() => expect(result.current.state.activeId).toBe(set.id))
    expect(await device.library.get(sample)).toBeDefined()
  })

  it('adds a Set made elsewhere and selects it', async () => {
    const { result } = await renderSets()
    await act(() => result.current.actions.add(emptySet({ id: 'imported' })))
    await waitFor(() => expect(result.current.state.active?.id).toBe('imported'))
  })

  it('exports a Set as a zip laid out like a card', async () => {
    const device = fakeDevice()
    const { set } = await typicalSet(device.library)
    await device.sets.put({ ...set, name: 'Live: Set #1' })
    const { result } = await renderSets(device)
    let ok = false
    await act(async () => {
      ok = await result.current.actions.exportZip(set.id)
    })
    expect(ok).toBe(true)
    const [download] = device.downloads
    expect(download).toMatchObject({ fileName: 'Live_ Set #1.zip', type: 'application/zip' })
    const files = Object.keys(unzipSync(download.bytes))
    expect(files).toContain(MANIFEST_PATH)
    expect(files).toContain('kits/808/KICK.wav')
  })

  it('imports an exported zip as a new Set named after the file', async () => {
    const device = fakeDevice()
    const { set } = await typicalSet(device.library)
    await device.sets.put({ ...set, name: 'Live' })
    const { result } = await renderSets(device)
    await act(() => result.current.actions.exportZip(set.id))
    const [{ bytes }] = device.downloads
    const file = new File([bytes.slice().buffer], 'live.zip', { type: 'application/zip' })
    let imported: Awaited<ReturnType<typeof result.current.actions.importZip>> = null
    await act(async () => {
      imported = await result.current.actions.importZip(file, 'New set')
    })
    // `Live` is taken, ignoring case.
    expect(imported).toMatchObject({ name: 'live (2)', issues: [] })
    await waitFor(() => expect(result.current.state.active?.name).toBe('live (2)'))
    expect(result.current.state.active).toMatchObject({
      info: set.info,
      files: set.files,
      origin: { kind: 'zip', fileName: 'live.zip' },
    })
  })

  it('reports a refused zip and makes no Set', async () => {
    const { result } = await renderSets()
    const zip = zipSync({ 'kick.wav': new Uint8Array(4) })
    await act(() =>
      result.current.actions.importZip(new File([zip.slice().buffer], 'samples.zip'), 'New set'),
    )
    expect(result.current.state.error).toEqual({ action: 'import', code: 'sets.zip-no-manifest' })
    expect(result.current.state.sets).toEqual([])
  })

  it('reports an export the Library cannot supply', async () => {
    const device = fakeDevice()
    const { set } = await typicalSet(device.library)
    await device.sets.put({ ...set, files: {} })
    const { result } = await renderSets(device)
    await act(() => result.current.actions.exportZip(set.id))
    expect(result.current.state.error).toEqual({ action: 'export', code: 'sets.sample-missing' })
    expect(device.downloads).toEqual([])
    act(() => result.current.actions.clearError())
    expect(result.current.state.error).toBeNull()
  })

  it('reports a Set that could not be saved, leaving the active one', async () => {
    const device = fakeDevice()
    await device.sets.put(emptySet({ id: 'kept' }))
    const { result } = await renderSets(device)
    await waitFor(() => expect(result.current.state.activeId).toBe('kept'))
    vi.spyOn(device.sets, 'put').mockRejectedValue(new WorkspaceError('quota'))
    let id: string | null = 'x'
    await act(async () => {
      id = await result.current.actions.create('Full')
    })
    expect(id).toBeNull()
    expect(result.current.state.error).toEqual({ action: 'create', code: 'workspace.quota' })
    expect(result.current.state.activeId).toBe('kept')
  })
})
