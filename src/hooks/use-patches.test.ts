import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { fakeDevice, withDevice, type FakeDevice } from './test/fake-device'
import { usePatches } from './use-patches'

async function renderPatches(device: FakeDevice = fakeDevice()) {
  const hook = renderHook(() => usePatches(), { wrapper: withDevice(device) })
  await waitFor(() => expect(hook.result.current.state.loading).toBe(false))
  return { device, ...hook }
}

describe('usePatches', () => {
  it('lists every factory patch with its disc position', async () => {
    const { result } = await renderPatches()
    expect(result.current.state.results).toHaveLength(FACTORY_PATCHES.length)
    expect(result.current.state.results[42]).toMatchObject({
      patch: { index: 42 },
      discClicks: 42,
      favourite: false,
      tags: [],
    })
  })

  it('searches and filters by bank', async () => {
    const { result } = await renderPatches()
    act(() => result.current.actions.setBank('piano'))
    expect(result.current.state.results.map((row) => row.patch.index)).toEqual([256])
    act(() => {
      result.current.actions.setBank(null)
      result.current.actions.setQuery('brass')
    })
    expect(result.current.state.results.length).toBeGreaterThan(0)
    for (const row of result.current.state.results) {
      expect(row.patch.name.toLowerCase()).toContain('brass')
    }
  })

  it('loads, toggles and stores favourites and tags', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(5, { index: 5, favourite: true, tags: ['warm'] })
    const { result } = await renderPatches(device)
    expect(result.current.state.results[5]).toMatchObject({ favourite: true, tags: ['warm'] })

    await act(() => result.current.actions.toggleFavourite(7))
    await act(() => result.current.actions.setTags(7, [' bright ', '', 'lead', 'bright']))
    expect(device.patchMeta.items.get(7)).toEqual({
      index: 7,
      favourite: true,
      tags: ['bright', 'lead'],
    })
    expect(result.current.state.results[7].tags).toEqual(['bright', 'lead'])

    act(() => result.current.actions.setFavouritesOnly(true))
    expect(result.current.state.results.map((row) => row.patch.index)).toEqual([5, 7])
  })

  it('suggests the tags in use, and tags several at once in their known spelling', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(5, { index: 5, favourite: false, tags: ['Warm', 'pad'] })
    device.patchMeta.items.set(6, { index: 6, favourite: true, tags: ['pad'] })
    const { result } = await renderPatches(device)
    expect(result.current.state.tags).toEqual([
      { tag: 'pad', count: 2 },
      { tag: 'Warm', count: 1 },
    ])

    let changed = 0
    await act(async () => {
      changed = await result.current.actions.tag(7, 'warm, bright', true)
    })
    expect(changed).toBe(1)
    expect(device.patchMeta.items.get(7)?.tags).toEqual(['Warm', 'bright'])
    await act(async () => {
      changed = await result.current.actions.tag(7, 'WARM', true)
    })
    expect(changed).toBe(0)
    await act(async () => {
      changed = await result.current.actions.tag(6, 'pad', false)
    })
    expect(changed).toBe(1)
    // Its favourite keeps the patch's record.
    expect(device.patchMeta.items.get(6)).toEqual({ index: 6, favourite: true, tags: [] })
    expect(result.current.state.tags.map(({ tag }) => tag)).toEqual(['bright', 'pad', 'Warm'])
  })

  it('finds patches by their tags as well as their names', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(9, { index: 9, favourite: false, tags: ['Intro pad'] })
    const { result } = await renderPatches(device)
    act(() => result.current.actions.setQuery('intro'))
    expect(result.current.state.results.map((row) => row.patch.index)).toEqual([9])
  })

  it('reports a workspace that cannot be read or written', async () => {
    const device = fakeDevice()
    device.patchMeta.failWith = 'unavailable'
    const { result } = await renderPatches(device)
    expect(result.current.state.error).toBe('workspace.unavailable')
    device.patchMeta.failWith = 'quota'
    let ok = true
    await act(async () => {
      ok = await result.current.actions.toggleFavourite(1)
    })
    expect(ok).toBe(false)
    expect(result.current.state.error).toBe('workspace.quota')
    expect(result.current.state.results[1].favourite).toBe(false)
  })
})
