import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { fakeDevice, withDevice } from './test/fake-device'
import { useWorkspace } from './use-workspace'

describe('useWorkspace', () => {
  it('reads storage usage and the snapshots of a card', async () => {
    const device = fakeDevice()
    await device.snapshots.add({ cardLabel: 'A', takenAt: 1, manifestText: 'one' })
    await device.snapshots.add({ cardLabel: 'B', takenAt: 2, manifestText: 'other' })
    await device.snapshots.add({ cardLabel: 'A', takenAt: 3, manifestText: 'two' })
    const { result, rerender } = renderHook(({ label }) => useWorkspace(label), {
      wrapper: withDevice(device),
      initialProps: { label: 'A' as string | null },
    })
    await waitFor(() => expect(result.current.state.usage).not.toBeNull())
    expect(result.current.state.usage).toEqual({ used: 0, quota: 1024 ** 3, persisted: false })
    expect(result.current.state.snapshots.map((item) => item.manifestText)).toEqual(['two', 'one'])
    rerender({ label: null })
    await waitFor(() => expect(result.current.state.snapshots).toEqual([]))
  })

  it('lists a snapshot as soon as one is added elsewhere, such as by a save', async () => {
    const device = fakeDevice()
    const { result, unmount } = renderHook(() => useWorkspace('A'), {
      wrapper: withDevice(device),
    })
    await waitFor(() => expect(result.current.state.usage).not.toBeNull())
    expect(result.current.state.snapshots).toEqual([])
    await act(() => device.snapshots.add({ cardLabel: 'A', takenAt: 5, manifestText: 'kept' }))
    await waitFor(() => expect(result.current.state.snapshots).toHaveLength(1))
    expect(result.current.state.snapshots[0].manifestText).toBe('kept')

    unmount()
    const list = vi.spyOn(device.snapshots, 'list')
    await device.snapshots.add({ cardLabel: 'A', takenAt: 6, manifestText: 'later' })
    expect(list).not.toHaveBeenCalled()
  })

  it('requests persistence', async () => {
    const device = fakeDevice()
    const { result } = renderHook(() => useWorkspace(), { wrapper: withDevice(device) })
    await waitFor(() => expect(result.current.state.usage).not.toBeNull())
    let granted = false
    await act(async () => {
      granted = await result.current.actions.requestPersistence()
    })
    expect(granted).toBe(true)
    expect(result.current.state.usage?.persisted).toBe(true)
  })

  it('reports a workspace that cannot be read', async () => {
    const device = fakeDevice()
    device.snapshots.failWith = 'unavailable'
    const { result } = renderHook(() => useWorkspace('A'), { wrapper: withDevice(device) })
    await waitFor(() => expect(result.current.state.error).toBe('workspace.unavailable'))
  })
})
