import { act, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { clearKitKey, setKitKey } from '@/lib/card/model'
import { typicalCard } from '@/test/fixtures/cards'
import { emptySet } from '@/test/fixtures/sets'
import { fakeDevice } from './test/fake-device'
import { renderWithSet, setFromCard } from './test/set-harness'
import { usePlaceOnKit } from './use-place-on-kit'
import { useSlots } from './use-slots'

async function renderTypical(options: { saveDelayMs?: number } = {}) {
  const device = fakeDevice()
  const set = await setFromCard(device, typicalCard())
  const hook = await renderWithSet(
    device,
    (current) => {
      const slots = useSlots(current)
      return { slots, place: usePlaceOnKit(current, slots.actions) }
    },
    options,
  )
  return { device, set, ...hook }
}

describe('undo and redo of a Set', () => {
  it('takes an edit back and makes it again, saving each like any edit', async () => {
    const { result, device, set } = await renderTypical({ saveDelayMs: 20 })
    const kit = async () => (await device.sets.get(set.id))?.info.kit
    const before = [...result.current.set.state.info.kit]
    expect(result.current.set.state).toMatchObject({ undo: null, redo: null })

    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    expect(result.current.set.state.undo).toMatchObject({ kind: 'pad-cleared', key: 0 })
    await waitFor(async () => expect((await kit())?.[0]).toBe(65_535))
    // Saving doesn't end the history.
    await waitFor(() => expect(result.current.set.state.dirty).toBe(false))

    act(() => {
      expect(result.current.set.actions.undo()).toMatchObject({ kind: 'pad-cleared' })
    })
    expect(result.current.set.state.info.kit).toEqual(before)
    expect(result.current.set.state).toMatchObject({ undo: null, dirty: true })
    await waitFor(async () => expect(await kit()).toEqual(before))

    act(() => {
      result.current.set.actions.redo()
    })
    expect(result.current.set.state.info.kit[0]).toBe(65_535)
    act(() => {
      expect(result.current.set.actions.redo()).toBeNull()
    })
  })

  it('brings back the Library sample behind a slot that was cleared and saved', async () => {
    const { result, device, set } = await renderTypical()
    const { files } = result.current.set.state
    const file = result.current.set.state.info.slots[0].file.toLowerCase()
    act(() => result.current.slots.actions.clear(258))
    await act(() => result.current.set.actions.flush())
    expect((await device.sets.get(set.id))?.files[file]).toBeUndefined()

    act(() => {
      result.current.set.actions.undo()
    })
    await act(() => result.current.set.actions.flush())
    expect((await device.sets.get(set.id))?.files[file]).toBe(files[file])
    await waitFor(() => expect(result.current.set.state.issues).toEqual([]))
  })

  it('undoes samples placed on the kit in one step, leaving them in the Library', async () => {
    const { result, device } = await renderTypical()
    const { info } = result.current.set.state
    const ids = (await device.library.list()).slice(0, 3).map(({ id }) => id)
    const count = (await device.library.list()).length
    await act(async () => {
      const placing = result.current.place(ids)
      // Not while it's part done.
      await Promise.resolve()
      expect(result.current.set.actions.undo()).toBeNull()
      await placing
    })
    expect(result.current.set.state.undo).toMatchObject({ kind: 'pad-samples', count: 3 })
    act(() => {
      result.current.set.actions.undo()
    })
    expect(result.current.set.state.info).toEqual(info)
    expect(result.current.set.state.undo).toBeNull()
    expect(await device.library.list()).toHaveLength(count)
  })

  it('shows a sample deleted from the Library since as missing', async () => {
    const { result, device } = await renderTypical()
    const file = result.current.set.state.info.slots[0].file.toLowerCase()
    const id = result.current.set.state.files[file]
    act(() => result.current.slots.actions.clear(258))
    await act(() => result.current.set.actions.flush())
    await device.library.remove(id)
    act(() => {
      result.current.set.actions.undo()
    })
    await waitFor(() =>
      expect(result.current.set.state.issues.map(({ code }) => code)).toContain(
        'slot.file-missing',
      ),
    )
  })

  it('can undo restoring a version', async () => {
    const { result } = await renderTypical()
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    await act(() => result.current.set.actions.flush())
    await waitFor(() => expect(result.current.set.state.versions).toHaveLength(2))
    await act(() => result.current.set.actions.restore(result.current.set.state.versions[1]))
    expect(result.current.set.state.info.kit[0]).toBe(258)
    act(() => {
      result.current.set.actions.undo()
    })
    expect(result.current.set.state.info.kit[0]).toBe(65_535)
  })

  it('keeps the history over a rename, and clears it when the Set changes elsewhere', async () => {
    const { result, device, set } = await renderTypical()
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    await act(() => result.current.set.actions.flush())
    await act(() => result.current.sets.actions.rename(set.id, 'Renamed'))
    await waitFor(() => expect(result.current.set.state.record?.name).toBe('Renamed'))
    expect(result.current.set.state.undo).not.toBeNull()

    const stored = (await device.sets.get(set.id))!
    await act(() =>
      device.sets.put({
        ...stored,
        info: setKitKey(stored.info, 5, 258),
        updatedAt: stored.updatedAt + 1_000,
      }),
    )
    await waitFor(() => expect(result.current.set.state.info.kit[5]).toBe(258))
    await waitFor(() => expect(result.current.set.state.undo).toBeNull())
    act(() => {
      expect(result.current.set.actions.undo()).toBeNull()
    })
    expect(result.current.set.state.info.kit[5]).toBe(258)
  })

  it('goes through the conflict check, and a conflict clears the history', async () => {
    const { result, device, set } = await renderTypical()
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    await act(() => result.current.set.actions.flush())
    act(() => {
      result.current.set.actions.undo()
    })
    const stored = (await device.sets.get(set.id))!
    await act(() => device.sets.put({ ...stored, info: setKitKey(stored.info, 5, 258) }))
    await act(() => result.current.set.actions.flush())
    expect(result.current.set.state.error?.action).toBe('conflict')
    expect((await device.sets.get(set.id))?.info.kit[5]).toBe(258)
    await waitFor(() => expect(result.current.set.state).toMatchObject({ undo: null, redo: null }))
  })

  it('clears the history when another Set is selected, and doesn’t bring it back', async () => {
    const { result, device, set } = await renderTypical()
    await device.sets.put(emptySet({ id: 'other', updatedAt: 0 }))
    act(() => result.current.set.actions.edit((info) => clearKitKey(info, 0)))
    act(() => result.current.sets.actions.select('other'))
    await waitFor(() => expect(result.current.set.state.id).toBe('other'))
    expect(result.current.set.state.undo).toBeNull()
    act(() => result.current.sets.actions.select(set.id))
    await waitFor(() => expect(result.current.set.state.info.kit[0]).toBe(65_535))
    expect(result.current.set.state.undo).toBeNull()
  })

  it('starts another step once a control has rested', async () => {
    const { result } = await renderTypical()
    const now = vi.spyOn(Date, 'now')
    const tune = (semitones: number, at: number) => {
      now.mockReturnValue(at)
      act(() => result.current.slots.actions.tune(258, semitones, 0, { control: 'semitones' }))
    }
    tune(1, 10_000)
    tune(2, 10_500)
    tune(3, 12_000)
    now.mockRestore()
    const semitones = () => result.current.slots.state.rows[0].semitones
    act(() => {
      result.current.set.actions.undo()
    })
    expect(semitones()).toBe(2)
    act(() => {
      result.current.set.actions.undo()
    })
    expect(semitones()).toBe(0)
  })
})
