import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { WorkspaceError } from '@/lib/workspace/errors'
import { sampleInput } from '@/lib/workspace/sample-library-contract'
import { fakeDevice, withDevice } from './test/fake-device'
import { useTagManager, type TagChange } from './use-tag-manager'

async function setup() {
  const device = fakeDevice()
  const library = device.library
  const a = await library.add(sampleInput(1, { name: 'A', tags: ['TR-808', 'kick'] }))
  const b = await library.add(sampleInput(2, { name: 'B', tags: ['808', 'tr-808'] }))
  const c = await library.add(sampleInput(3, { name: 'C', tags: ['909'] }))
  const onChanged = vi.fn<(change: TagChange, complete: boolean) => void>()
  const hook = renderHook(() => useTagManager(onChanged), { wrapper: withDevice(device) })
  const tagsOf = async () =>
    Promise.all([a, b, c].map(async ({ id }) => (await library.get(id))?.tags))
  return { device, onChanged, tagsOf, ...hook }
}

describe('useTagManager', () => {
  it('merges a tag into another on every sample that has it, in any case', async () => {
    const { result, onChanged, tagsOf } = await setup()
    let complete = false
    await act(async () => {
      complete = await result.current.actions.apply({ kind: 'merge', tag: 'tr-808', to: '808' })
    })
    expect(complete).toBe(true)
    expect(await tagsOf()).toEqual([['808', 'kick'], ['808'], ['909']])
    expect(result.current.state).toMatchObject({
      running: null,
      finished: { kind: 'merge', tag: 'tr-808', to: '808', count: 2 },
      error: null,
    })
    expect(onChanged).toHaveBeenCalledWith({ kind: 'merge', tag: 'tr-808', to: '808' }, true)
  })

  it('renames and deletes a tag', async () => {
    const { result, tagsOf } = await setup()
    await act(async () => {
      await result.current.actions.apply({ kind: 'rename', tag: 'KICK', to: 'Kick' })
    })
    await act(async () => {
      await result.current.actions.apply({ kind: 'delete', tag: '909' })
    })
    expect(await tagsOf()).toEqual([['TR-808', 'Kick'], ['808', 'tr-808'], []])
    expect(result.current.state.finished).toEqual({ kind: 'delete', tag: '909', count: 1 })
    act(() => result.current.actions.dismiss())
    expect(result.current.state.finished).toBeNull()
  })

  it('keeps a tag added to a sample while the change is running', async () => {
    const { result, device, tagsOf } = await setup()
    const { library } = device
    const update = library.update.bind(library)
    // B gets a tag of its own while A is being changed.
    vi.spyOn(library, 'update').mockImplementationOnce(async (id, changes) => {
      const [b] = await library.list({ text: 'B' })
      await update(b.id, { tags: [...b.tags, 'new'] })
      return update(id, changes)
    })
    await act(async () => {
      await result.current.actions.apply({ kind: 'merge', tag: 'tr-808', to: '808' })
    })
    expect(await tagsOf()).toEqual([['808', 'kick'], ['808', 'new'], ['909']])
  })

  it('stops at a failure, says why and still lets lists catch up', async () => {
    const { result, device, onChanged } = await setup()
    vi.spyOn(device.library, 'update').mockRejectedValueOnce(new WorkspaceError('unavailable'))
    let complete = true
    await act(async () => {
      complete = await result.current.actions.apply({ kind: 'delete', tag: '808' })
    })
    expect(complete).toBe(false)
    expect(result.current.state).toMatchObject({
      running: null,
      finished: null,
      error: 'workspace.unavailable',
    })
    expect(onChanged).toHaveBeenCalledWith({ kind: 'delete', tag: '808' }, false)
  })
})
