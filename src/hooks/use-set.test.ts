import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { clearKitKey, clearSlot, setTrim } from '@/lib/card/model'
import { KIT_EMPTY } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import { WorkspaceError } from '@/lib/workspace/errors'
import { brokenCard, typicalCard } from '@/test/fixtures/cards'
import { emptySet } from '@/test/fixtures/sets'
import { md7Wav } from '@/test/fixtures/wav'
import { fakeDevice, withDevice } from './test/fake-device'
import { forgetActiveSet, renderWithSet, setFromCard } from './test/set-harness'
import { useKit } from './use-kit'
import { useSet } from './use-set'
import { useSets } from './use-sets'

async function renderTypical(options: { saveDelayMs?: number } = {}) {
  const device = fakeDevice()
  const set = await setFromCard(device, typicalCard())
  const hook = await renderWithSet(device, (current) => ({ kit: useKit(current) }), options)
  return { device, set, ...hook }
}

describe('useSet', () => {
  it('has nothing to edit when no Set is active', async () => {
    const { result } = await renderWithSet(fakeDevice(), () => ({}), { ready: false })
    await waitFor(() => expect(result.current.sets.state.status).toBe('ready'))
    expect(result.current.set.state).toMatchObject({ status: 'none', id: null, record: null })
    expect(result.current.set.state.info.slots).toEqual([])
    // Edits have nowhere to go.
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    expect(result.current.set.state.dirty).toBe(false)
  })

  it('is loading, not without a Set, while the first one may still be on its way', async () => {
    forgetActiveSet()
    const { result, rerender } = renderHook(
      ({ waiting }) => {
        const sets = useSets()
        return { sets, set: useSet(sets, { waiting }) }
      },
      { wrapper: withDevice(fakeDevice()), initialProps: { waiting: true } },
    )
    expect(result.current.set.state.status).toBe('loading')
    await waitFor(() => expect(result.current.sets.state.status).toBe('ready'))
    expect(result.current.set.state.status).toBe('loading')
    rerender({ waiting: false })
    expect(result.current.set.state.status).toBe('none')
  })

  it('reads the Library samples the Set uses and validates it as a card', async () => {
    const { result, set } = await renderTypical()
    const { state } = result.current.set
    expect(state).toMatchObject({ status: 'ready', id: set.id, dirty: false, issues: [] })
    expect(state.paths).toHaveLength(9)
    expect(state.wav.get('loops/break_96.wav')).toMatchObject({ channels: 2, sampleRate: 44_100 })
    expect(state.entries).toEqual(
      expect.arrayContaining([
        { path: 'kits', kind: 'dir' },
        { path: 'kits/808/KICK.wav', kind: 'file', size: expect.any(Number) },
      ]),
    )
    const bytes = await state.source.read('KITS/808/kick.wav')
    expect(bytes).toEqual(await result.current.set.state.source.read('kits/808/KICK.wav'))
    await expect(state.source.read('nope.wav')).rejects.toBeInstanceOf(WorkspaceError)
  })

  it('reports a file the Set has no sample for', async () => {
    const device = fakeDevice()
    await setFromCard(device, brokenCard())
    const { result } = await renderWithSet(device, () => ({}))
    const codes = result.current.set.state.issues.map((issue) => issue.code)
    expect(codes).toContain('slot.file-missing')
  })

  it('throws bad edit arguments straight to the caller', async () => {
    const { result } = await renderTypical()
    expect(() => result.current.set.actions.edit((info) => setTrim(info, 258, 10, 5))).toThrow(
      RangeError,
    )
    expect(result.current.set.state.dirty).toBe(false)
  })

  it('saves edits automatically after a pause, keeping a version', async () => {
    const { result, device, set } = await renderTypical({ saveDelayMs: 20 })
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    expect(result.current.set.state.dirty).toBe(true)
    expect(result.current.kit.state.pads[0].slot).toBeNull()
    await waitFor(async () => expect((await device.sets.get(set.id))?.info.kit[0]).toBe(KIT_EMPTY))
    await waitFor(() => expect(result.current.set.state.dirty).toBe(false))
    expect(result.current.kit.state.pads[0].slot).toBeNull()
    expect(result.current.set.state.versions).toHaveLength(2)
  })

  it('saves several edits in a row once', async () => {
    const { result, device, set } = await renderTypical()
    const put = vi.spyOn(device.sets, 'put')
    act(() => {
      result.current.set.actions.edit((info) => clearKitKey(info, 0))
      result.current.set.actions.edit((info) => clearKitKey(info, 1))
    })
    await act(() => result.current.set.actions.flush())
    expect(put).toHaveBeenCalledTimes(1)
    const stored = await device.sets.get(set.id)
    expect(stored?.info.kit.slice(0, 2)).toEqual([KIT_EMPTY, KIT_EMPTY])
  })

  it('saves the Set being left when another is selected', async () => {
    const { result, device, set } = await renderTypical()
    await device.sets.put(emptySet({ id: 'other', updatedAt: 0 }))
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    act(() => result.current.sets.actions.select('other'))
    await waitFor(async () => expect((await device.sets.get(set.id))?.info.kit[0]).toBe(KIT_EMPTY))
    await waitFor(() => expect(result.current.set.state.id).toBe('other'))
    // Switching swaps what the kit shows.
    expect(result.current.kit.state.pads.every((pad) => pad.slot === null)).toBe(true)
    expect(result.current.set.state.dirty).toBe(false)
  })

  it('saves when the page is hidden for good, and on unmount', async () => {
    const { result, device, set, unmount } = await renderTypical()
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    await waitFor(async () => expect((await device.sets.get(set.id))?.info.kit[0]).toBe(KIT_EMPTY))

    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 1)))
    unmount()
    await waitFor(async () => expect((await device.sets.get(set.id))?.info.kit[1]).toBe(KIT_EMPTY))
  })

  it('keeps a rename made while edits wait, and drops files the manifest no longer uses', async () => {
    const { result, device, set } = await renderTypical()
    act(() => result.current.set.actions.edit((info) => clearSlot(info, 258)))
    await act(() => result.current.sets.actions.rename(set.id, 'Renamed'))
    await act(() => result.current.set.actions.flush())
    const stored = await device.sets.get(set.id)
    expect(stored?.name).toBe('Renamed')
    expect(stored?.files['kits/808/kick.wav']).toBeUndefined()
    // COWBELL was bound but never used by the manifest.
    expect(stored?.files['kits/perc/cowbell.wav']).toBeUndefined()
    expect(Object.keys(stored?.files ?? {})).toHaveLength(8)
  })

  it('binds a Library sample to a card path', async () => {
    const { result, device } = await renderTypical()
    const bytes = md7Wav(480)
    const header = readWavInfo(bytes)
    if (header.status !== 'ok') throw new Error('bad fixture')
    const sample = await device.library.add({
      name: 'NEW',
      fileName: 'NEW.wav',
      original: bytes,
      originalInfo: header.info,
      md7: bytes,
      md7Info: header.info,
    })
    act(() => result.current.set.actions.bindSample('samples/NEW.wav', sample.id))
    expect(result.current.set.state.files['samples/new.wav']).toBe(sample.id)
    expect(await result.current.set.state.source.read('samples/new.wav')).toEqual(bytes)
  })

  it('undoes by restoring a saved version', async () => {
    const { result, device, set } = await renderTypical()
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    await act(() => result.current.set.actions.flush())
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 1)))
    await act(() => result.current.set.actions.flush())
    await waitFor(() => expect(result.current.set.state.versions).toHaveLength(3))

    // Newest first: [1] is the Set before the last edit.
    const before = result.current.set.state.versions[1]
    await act(() => result.current.set.actions.restore(before))
    expect(result.current.set.state.info.kit[0]).toBe(KIT_EMPTY)
    expect(result.current.set.state.info.kit[1]).toBe(set.info.kit[1])
    expect((await device.sets.get(set.id))?.info.kit[1]).toBe(set.info.kit[1])
    await waitFor(() => expect(result.current.set.state.versions).toHaveLength(4))
  })

  it('keeps edits that could not be saved, and says why', async () => {
    const { result, device } = await renderTypical()
    vi.spyOn(device.sets, 'put').mockRejectedValueOnce(new WorkspaceError('quota'))
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    let saved = true
    await act(async () => {
      saved = await result.current.set.actions.flush()
    })
    expect(saved).toBe(false)
    expect(result.current.set.state).toMatchObject({
      dirty: true,
      error: { action: 'save', code: 'workspace.quota' },
    })
    await act(async () => {
      saved = await result.current.set.actions.flush()
    })
    expect(saved).toBe(true)
    act(() => result.current.set.actions.clearError())
    expect(result.current.set.state.error).toBeNull()
  })
})
