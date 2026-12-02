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
      note: '',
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

  it('loads, toggles and stores favourites and notes', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(5, { index: 5, favourite: true, note: 'warm' })
    const { result } = await renderPatches(device)
    expect(result.current.state.results[5]).toMatchObject({ favourite: true, note: 'warm' })

    await act(() => result.current.actions.toggleFavourite(7))
    await act(() => result.current.actions.setNote(7, 'bright'))
    expect(device.patchMeta.items.get(7)).toEqual({ index: 7, favourite: true, note: 'bright' })

    act(() => result.current.actions.setFavouritesOnly(true))
    expect(result.current.state.results.map((row) => row.patch.index)).toEqual([5, 7])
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
