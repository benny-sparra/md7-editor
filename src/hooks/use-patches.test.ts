import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { dx7FactoryVoice, dx7ToHex } from '@/lib/patches/dx7'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { PATCH_NAME_MAX } from '@/lib/patches/name'
import { junoFactoryPatch, junoToHex } from '@/lib/patches/juno'
import { factoryPatchWire } from '@/lib/patches/wire'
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

  it('saves an edited Juno patch as the user’s own, and loads it again', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(0, { index: 0, favourite: true, tags: ['brass'] })
    const { result } = await renderPatches(device)
    const factory = junoFactoryPatch(0)
    expect(result.current.state.results[0].junoEdit).toBeNull()

    // Two changes in one tick, as a knob being turned makes them: neither loses the other.
    await act(() =>
      Promise.all([
        result.current.actions.editJuno(0, { ...factory, vcfFreq: 10 }),
        result.current.actions.editJuno(0, { ...factory, vcfFreq: 11 }),
      ]),
    )
    const edited = { ...factory, vcfFreq: 11 }
    expect(device.patchMeta.items.get(0)).toEqual({
      index: 0,
      favourite: true,
      tags: ['brass'],
      juno: junoToHex(edited),
    })
    // The factory data is as it was.
    expect(junoFactoryPatch(0)).toEqual(factory)

    await act(() => result.current.actions.toggleFavourite(0))
    expect(result.current.state.results[0].junoEdit).toEqual(edited)

    const again = await renderPatches(device)
    expect(again.result.current.state.results[0].junoEdit).toEqual(edited)
  })

  it('saves an edited DX7 voice, loads it again, and forgets one put back or reset', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(128, { index: 128, favourite: true, tags: [] })
    const { result } = await renderPatches(device)
    const factory = dx7FactoryVoice(128)
    const edited = { ...factory, feedback: 2 }
    await act(() => result.current.actions.editDx7(128, edited))
    expect(device.patchMeta.items.get(128)).toEqual({
      index: 128,
      favourite: true,
      tags: [],
      dx7: dx7ToHex(edited),
    })
    expect(result.current.actions.edits(128).dx7).toEqual(edited)
    await act(() => result.current.actions.toggleFavourite(128))
    const again = await renderPatches(device)
    expect(again.result.current.state.results[128].dx7Edit).toEqual(edited)

    await act(() => result.current.actions.editDx7(128, factory))
    expect(device.patchMeta.items.get(128)?.dx7).toBeUndefined()
    await act(() => result.current.actions.editDx7(128, edited))
    await act(() => result.current.actions.editDx7(128, null))
    expect(result.current.state.results[128].dx7Edit).toBeNull()
  })

  it('keeps the rows’ actions and unchanged values through an edit, so they needn’t render', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(1, {
      index: 1,
      favourite: false,
      tags: ['brass'],
      juno: junoToHex({ ...junoFactoryPatch(1), vcfFreq: 3 }),
    })
    const { result } = await renderPatches(device)
    const before = result.current
    await act(() => before.actions.editJuno(0, { ...junoFactoryPatch(0), vcfFreq: 10 }))
    const after = result.current

    expect(after.state.results[0].junoEdit?.vcfFreq).toBe(10)
    expect(after.state.results[1].junoEdit).toBe(before.state.results[1].junoEdit)
    expect(after.state.results[1].tags).toBe(before.state.results[1].tags)
    expect(after.state.tags).toBe(before.state.tags)
    for (const name of ['toggleFavourite', 'tag', 'editJuno'] as const) {
      expect(after.actions[name]).toBe(before.actions[name])
    }
  })

  it('remembers the version a card was given, through a reset and a reload', async () => {
    const { device, result } = await renderPatches()
    const edited = { ...junoFactoryPatch(0), vcfFreq: 5 }
    await act(() => result.current.actions.editJuno(0, edited))
    const [version] = result.current.state.versions
    const wire = factoryPatchWire(FACTORY_PATCHES[0], { juno: edited, dx7: null })
    expect(version).toEqual({ index: 0, wire, saved: undefined })
    await act(() => result.current.actions.markSaved([version]))
    expect(result.current.state.versions).toEqual([{ index: 0, wire, saved: wire }])

    // Reset, it's still on the card, which is something to save.
    await act(() => result.current.actions.editJuno(0, null))
    const again = (await renderPatches(device)).result
    expect(again.current.state.versions).toEqual([{ index: 0, wire: null, saved: wire }])
    await act(() => again.current.actions.markSaved(again.current.state.versions))
    expect(again.current.state.versions).toEqual([])
    expect(device.patchMeta.items.get(0)?.saved).toBeUndefined()
  })

  it('forgets an edit put back to the factory settings, or reset', async () => {
    const { result, device } = await renderPatches()
    const factory = junoFactoryPatch(3)
    await act(() => result.current.actions.editJuno(3, { ...factory, vcfFreq: 1 }))
    await act(() => result.current.actions.editJuno(3, factory))
    expect(device.patchMeta.items.get(3)?.juno).toBeUndefined()
    await act(() => result.current.actions.editJuno(3, { ...factory, vcfFreq: 1 }))
    await act(() => result.current.actions.editJuno(3, null))
    expect(result.current.state.results[3].junoEdit).toBeNull()
  })

  it('keeps an edit on screen when it can’t be stored, and says so', async () => {
    const { result, device } = await renderPatches()
    device.patchMeta.failWith = 'quota'
    const edited = { ...junoFactoryPatch(0), vcfFreq: 1 }
    await act(() => result.current.actions.editJuno(0, edited))
    expect(result.current.state.results[0].junoEdit).toEqual(edited)
    expect(result.current.state.error).toBe('workspace.quota')
  })

  it('ignores a stored edit that isn’t a patch', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(0, { index: 0, favourite: false, tags: [], juno: 'not a patch' })
    device.patchMeta.items.set(128, { index: 128, favourite: false, tags: [], dx7: 'ff' })
    const { result } = await renderPatches(device)
    expect(result.current.state.results[0].junoEdit).toBeNull()
    expect(result.current.state.results[128].dx7Edit).toBeNull()
  })

  it('loads, toggles and stores favourites and tags', async () => {
    const device = fakeDevice()
    device.patchMeta.items.set(5, { index: 5, favourite: true, tags: ['warm'] })
    const { result } = await renderPatches(device)
    expect(result.current.state.results[5]).toMatchObject({ favourite: true, tags: ['warm'] })

    await act(() => result.current.actions.toggleFavourite(7))
    await act(() => result.current.actions.tag(7, ' bright , , lead, bright', true))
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

  it('names a patch, finds it by either name, and goes back to the factory’s', async () => {
    const { device, result } = await renderPatches()
    const factory = FACTORY_PATCHES[2].name
    const found = (query: string) => {
      act(() => result.current.actions.setQuery(query))
      return result.current.state.results.map((row) => row.patch.index)
    }
    await act(() => result.current.actions.rename(2, '  Lead \n  line '))
    expect(result.current.state.nameOf(2)).toBe('Lead line')
    expect(found('lead line')).toEqual([2])
    expect(result.current.state.results[0].name).toBe('Lead line')
    expect(found(factory)).toContain(2)
    // It's kept through other changes, and isn't an edit to save to a card.
    await act(() => result.current.actions.toggleFavourite(2))
    await act(() => result.current.actions.editJuno(2, junoFactoryPatch(3)))
    await act(() => result.current.actions.editJuno(2, null))
    expect(result.current.state.versions).toEqual([])
    expect((await renderPatches(device)).result.current.state.nameOf(2)).toBe('Lead line')

    // A name can't be empty.
    await act(() => result.current.actions.rename(2, '   '))
    expect(result.current.state.nameOf(2)).toBe('Lead line')
    await act(() => result.current.actions.rename(2, factory))
    expect(result.current.state.nameOf(2)).toBe(factory)
    expect(device.patchMeta.items.get(2)?.name).toBeUndefined()
    await act(() => result.current.actions.rename(2, 'x'.repeat(200)))
    expect(result.current.state.nameOf(2)).toHaveLength(PATCH_NAME_MAX)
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
