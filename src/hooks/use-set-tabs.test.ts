/**
 * Two tabs on one workspace: each has its own `IdbSetStore` over the same database.
 */
import 'fake-indexeddb/auto'
import { act, waitFor } from '@testing-library/react'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'

import { emptyLoadInfo } from '@/lib/card/parse'
import { KIT_EMPTY } from '@/lib/card/types'
import type { LoadInfo } from '@/lib/card/types'
import { IdbSetStore } from '@/lib/workspace/set-store'
import { emptySet } from '@/test/fixtures/sets'
import { fakeDevice, type FakeDevice } from './test/fake-device'
import { renderWithSet } from './test/set-harness'

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

const setPad =
  (pad: number, slot: number) =>
  (info: LoadInfo): LoadInfo => ({ ...info, kit: info.kit.map((v, i) => (i === pad ? slot : v)) })

async function twoTabs() {
  const device = fakeDevice()
  const tab = () => ({ ...device, sets: new IdbSetStore() }) as unknown as FakeDevice
  const first = tab()
  await first.sets.put(emptySet({ id: 's', info: emptyLoadInfo() }))
  const a = await renderWithSet(first, () => ({}))
  const b = await renderWithSet(tab(), () => ({}))
  return { store: first.sets, a: a.result, b: b.result }
}

describe('a Set open in two tabs', () => {
  it('shows another tab’s save in an idle tab', async () => {
    const { a, b } = await twoTabs()
    act(() => a.current.set.actions.edit(setPad(0, 258)))
    await act(() => a.current.set.actions.flush())
    await waitFor(() => expect(b.current.set.state.info.kit[0]).toBe(258))
    await waitFor(() => expect(b.current.set.state.versions).toHaveLength(2))

    // Its next edit builds on that save.
    act(() => b.current.set.actions.edit(setPad(1, 259)))
    await act(async () => expect(await b.current.set.actions.flush()).toBe(true))
    await waitFor(() => expect(a.current.set.state.info.kit.slice(0, 2)).toEqual([258, 259]))
    expect(a.current.set.state.error).toBeNull()
    expect(b.current.set.state.error).toBeNull()
  })

  it('keeps both sides when an unsaved edit is overtaken', async () => {
    const { store, a, b } = await twoTabs()
    act(() => b.current.set.actions.edit(setPad(1, 259)))
    act(() => a.current.set.actions.edit(setPad(0, 258)))
    await act(() => a.current.set.actions.flush())
    await act(async () => expect(await b.current.set.actions.flush()).toBe(false))

    // The newer Set stays; the overtaken edit is the version before it.
    expect((await store.get('s'))?.info.kit.slice(0, 2)).toEqual([258, KIT_EMPTY])
    const [current, mine] = await store.versions('s')
    expect(current.info.kit.slice(0, 2)).toEqual([258, KIT_EMPTY])
    expect(mine.info.kit.slice(0, 2)).toEqual([KIT_EMPTY, 259])
    expect(b.current.set.state.error).toEqual({ action: 'conflict', code: 'workspace.conflict' })
    await waitFor(() => expect(b.current.set.state.info.kit[0]).toBe(258))
    expect(b.current.set.state.dirty).toBe(false)

    // Restoring it brings it back.
    await waitFor(() => expect(b.current.set.state.versions[1]?.info.kit[1]).toBe(259))
    await act(async () =>
      expect(await b.current.set.actions.restore(b.current.set.state.versions[1])).toBe(true),
    )
    expect((await store.get('s'))?.info.kit[1]).toBe(259)
  })

  it('doesn’t take an edit made during its own save for another tab’s', async () => {
    const { store, a } = await twoTabs()
    act(() => a.current.set.actions.edit(setPad(0, 258)))
    await act(async () => {
      const first = a.current.set.actions.flush()
      a.current.set.actions.edit(setPad(1, 259))
      await first
      await a.current.set.actions.flush()
    })
    expect((await store.get('s'))?.info.kit.slice(0, 2)).toEqual([258, 259])
    expect(a.current.set.state.error).toBeNull()
  })
})
