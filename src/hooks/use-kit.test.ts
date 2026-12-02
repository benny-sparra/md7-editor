import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { KIT_EMPTY } from '@/lib/card/types'
import { firmwareExampleCard, typicalCard } from '@/test/fixtures/cards'
import { fakeDevice, withDevice } from './test/fake-device'
import { useCard } from './use-card'
import { useKit } from './use-kit'

async function renderKit(files = typicalCard().files) {
  const device = fakeDevice({ card: new MemoryCardStore(files) })
  const hook = renderHook(
    () => {
      const card = useCard()
      return { card, kit: useKit(card) }
    },
    { wrapper: withDevice(device) },
  )
  await act(() => hook.result.current.card.actions.open())
  await waitFor(() => expect(hook.result.current.card.state.probing).toBe(0))
  return hook
}

describe('useKit', () => {
  it('shows 13 pads from C4 to C5 with the black keys marked', async () => {
    const { result } = await renderKit()
    const { pads } = result.current.kit.state
    expect(pads).toHaveLength(13)
    expect(pads.map((pad) => pad.note)).toEqual([
      60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72,
    ])
    expect(pads.filter((pad) => pad.black).map((pad) => pad.key)).toEqual([1, 3, 6, 8, 10])
    expect(pads[0]).toMatchObject({ slot: 258, displayName: 'KICK.wav' })
    expect(pads[6]).toMatchObject({ slot: 266, displayName: 'BREAK_96.wav' })
    expect(pads[7]).toMatchObject({ slot: null, record: null, displayName: null })
  })

  it('shows a pad pointing at an empty slot without a record', async () => {
    const { result } = await renderKit(firmwareExampleCard().files)
    expect(result.current.kit.state.pads[2]).toMatchObject({ slot: 260, record: null })
  })

  it('assigns and clears pads', async () => {
    const { result } = await renderKit()
    act(() => result.current.kit.actions.assign(12, 260))
    expect(result.current.kit.state.pads[12]).toMatchObject({ slot: 260, displayName: 'CLAP.wav' })
    act(() => result.current.kit.actions.clear(0))
    expect(result.current.card.state.info.kit[0]).toBe(KIT_EMPTY)
    expect(result.current.card.state.dirty).toBe(true)
  })

  it('throws for keys outside the key bed', async () => {
    const { result } = await renderKit()
    expect(() => result.current.kit.actions.assign(13, 258)).toThrow(RangeError)
  })
})
