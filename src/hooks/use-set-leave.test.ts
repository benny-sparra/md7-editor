/**
 * A page that goes away with edits not saved yet, and the load after it. Each page has its own
 * `IdbSetStore` over the same database, and none of the first page's saves finish once it has gone.
 */
import 'fake-indexeddb/auto'
import { act, cleanup, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { emptyLoadInfo } from '@/lib/card/parse'
import { KIT_EMPTY, type LoadInfo } from '@/lib/card/types'
import { WorkspaceError } from '@/lib/workspace/errors'
import { IdbSetStore } from '@/lib/workspace/set-store'
import { emptySet } from '@/test/fixtures/sets'
import { fakeDevice, type FakeDevice } from './test/fake-device'
import { renderWithSet } from './test/set-harness'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  localStorage.clear()
})

// Pages left open would hear the next test's `pagehide`.
afterEach(cleanup)

const setPad =
  (pad: number, slot: number) =>
  (info: LoadInfo): LoadInfo => ({ ...info, kit: info.kit.map((v, i) => (i === pad ? slot : v)) })

/** The first pads, as the Set `kit` holds them. */
const pads = (set: { info: LoadInfo } | undefined) => set?.info.kit.slice(0, 2)

const never = () => new Promise<never>(() => undefined)

async function openPage(options: { saveDelayMs?: number } = {}) {
  const sets = new IdbSetStore()
  const device = { ...fakeDevice(), kind: 'real', sets } as unknown as FakeDevice
  const { result } = await renderWithSet(device, () => ({}), options)
  return { sets, page: result }
}

/** Opens a page on an empty Set. */
async function firstPage(options?: { saveDelayMs?: number }) {
  await new IdbSetStore().put(emptySet({ id: 's', info: emptyLoadInfo() }))
  return openPage(options)
}

const leave = () =>
  act(() => {
    window.dispatchEvent(new Event('pagehide'))
  })

/** Leaves the page, which gets no further with the store. */
function leaveFor(sets: IdbSetStore) {
  vi.spyOn(sets, 'get').mockImplementation(never)
  vi.spyOn(sets, 'put').mockImplementation(never)
  leave()
}

describe('a page that goes away before its edits are saved', () => {
  it('has them saved by the next load, before that shows the Set', async () => {
    const first = await firstPage()
    act(() => first.page.current.set.actions.edit(setPad(0, 258)))
    leaveFor(first.sets)
    expect(pads(await new IdbSetStore().get('s'))).toEqual([KIT_EMPTY, KIT_EMPTY])

    const next = await openPage()
    expect(pads(next.page.current.set.state)).toEqual([258, KIT_EMPTY])
    expect(next.page.current.set.state).toMatchObject({ dirty: false, error: null })
    expect(pads(await next.sets.get('s'))).toEqual([258, KIT_EMPTY])
    expect(await next.sets.versions('s')).toHaveLength(2)

    // Only once.
    await openPage()
    expect(await next.sets.versions('s')).toHaveLength(2)
    expect(localStorage).toHaveLength(1)
  })

  it('doesn’t replace a newer save from another tab', async () => {
    const first = await firstPage()
    act(() => first.page.current.set.actions.edit(setPad(1, 259)))
    leaveFor(first.sets)
    const other = new IdbSetStore()
    const theirs = (await other.get('s'))!
    await other.put({ ...theirs, info: setPad(0, 258)(theirs.info) })

    const next = await openPage()
    expect(pads(next.page.current.set.state)).toEqual([258, KIT_EMPTY])
    expect(next.page.current.set.state.error).toEqual({
      action: 'conflict',
      code: 'workspace.conflict',
    })
    expect((await next.sets.versions('s')).map(pads)).toEqual([
      [258, KIT_EMPTY],
      [KIT_EMPTY, 259],
      [258, KIT_EMPTY],
      [KIT_EMPTY, KIT_EMPTY],
    ])
  })

  it('doesn’t take its own save, cut off before it heard back, for another tab’s', async () => {
    const first = await firstPage()
    const put = first.sets.put.bind(first.sets)
    vi.spyOn(first.sets, 'put').mockImplementation(async (set) => {
      await put(set)
      return never()
    })
    act(() => first.page.current.set.actions.edit(setPad(0, 258)))
    act(() => void first.page.current.set.actions.flush())
    await waitFor(async () => expect(pads(await new IdbSetStore().get('s'))?.[0]).toBe(258))
    act(() => first.page.current.set.actions.edit(setPad(1, 259)))
    leave()

    const next = await openPage()
    expect(pads(next.page.current.set.state)).toEqual([258, 259])
    expect(next.page.current.set.state.error).toBeNull()
  })

  it('saves them itself if it comes back', async () => {
    const { sets, page } = await firstPage({ saveDelayMs: 50 })
    act(() => page.current.set.actions.edit(setPad(0, 258)))
    leave()
    expect(localStorage).toHaveLength(2)
    await waitFor(async () => expect(pads(await sets.get('s'))?.[0]).toBe(258))
    await waitFor(() => expect(page.current.set.state.dirty).toBe(false))
    // Nothing is left for the next load but which Set is active.
    expect(localStorage).toHaveLength(1)
  })

  it('tries to save them at once where they can’t be kept', async () => {
    const { sets, page } = await firstPage()
    act(() => page.current.set.actions.edit(setPad(0, 258)))
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    leave()
    full.mockRestore()
    await waitFor(async () => expect(pads(await sets.get('s'))?.[0]).toBe(258))
  })

  it('leaves them for the load after when they can’t be saved, and says why', async () => {
    const first = await firstPage()
    act(() => first.page.current.set.actions.edit(setPad(0, 258)))
    leaveFor(first.sets)
    const put = vi
      .spyOn(IdbSetStore.prototype, 'put')
      .mockRejectedValueOnce(new WorkspaceError('quota'))
    const second = await openPage()
    put.mockRestore()
    expect(second.page.current.set.state.error).toEqual({
      action: 'save',
      code: 'workspace.quota',
    })
    const third = await openPage()
    expect(pads(third.page.current.set.state)).toEqual([258, KIT_EMPTY])
    expect(third.page.current.set.state.error).toBeNull()
  })
})
