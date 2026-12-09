import { act, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { KIT_TEMPLATES, planKitFill } from '@/lib/card/kit-templates'
import { assignSlot, setKitKey } from '@/lib/card/model'
import { KIT_EMPTY, SLOT_MIN } from '@/lib/card/types'
import { readWavInfo } from '@/lib/wav/read'
import { sampleInput } from '@/lib/workspace/sample-library-contract'
import type { LibrarySample, SampleRole } from '@/lib/workspace/types'
import { drum } from '@/test/fixtures/drums'
import { emptySet } from '@/test/fixtures/sets'
import { audioWav } from '@/test/fixtures/wav'
import { fakeDevice, type FakeDevice } from './test/fake-device'
import { renderWithSet } from './test/set-harness'
import { useKitFill } from './use-kit-fill'
import { useSlots } from './use-slots'

let seed = 0

/** The `WavInfo` of a fixture that must read. */
function readOk(bytes: Uint8Array) {
  const header = readWavInfo(bytes)
  if (header.status !== 'ok') throw new Error('fixture WAV unreadable')
  return header.info
}

async function addSample(
  device: FakeDevice,
  name: string,
  role: SampleRole | undefined,
  tags: string[] = ['808'],
): Promise<LibrarySample> {
  seed++
  return device.library.add(sampleInput(seed, { name, tags, ...(role ? { role } : {}) }))
}

async function renderFill(build: (device: FakeDevice) => Promise<void>) {
  const device = fakeDevice()
  await build(device)
  await device.sets.put(emptySet({ id: 'set-fill', name: 'Fill' }))
  const hook = await renderWithSet(device, (set) => {
    const slots = useSlots(set)
    return { slots, fill: useKitFill(set, slots.actions) }
  })
  return { device, ...hook }
}

const keyFile = (
  result: { current: { set: { state: { info: ReturnType<typeof emptySet>['info'] } } } },
  key: number,
) => {
  const { info } = result.current.set.state
  return info.slots.find((record) => record.slot === info.kit[key])?.file
}

describe('useKitFill', () => {
  it('lists every Library sample as a candidate', async () => {
    const { result } = await renderFill(async (device) => {
      await addSample(device, 'Kick B', 'kick', ['909'])
      await addSample(device, 'Kick A', 'kick')
    })
    const all = await result.current.fill.candidates()
    expect(Array.isArray(all) && all.map((sample) => sample.name)).toEqual(['Kick A', 'Kick B'])
  })

  it('fills the keys from a plan into a folder named after the tag', async () => {
    const { result } = await renderFill(async (device) => {
      await addSample(device, 'Kick A', 'kick')
      await addSample(device, 'Snare A', 'snare')
      await addSample(device, 'Snare B', 'snare')
      await addSample(device, 'Hat A', 'closed-hat')
    })
    const candidates = await result.current.fill.candidates()
    if (!Array.isArray(candidates)) throw new Error('no candidates')
    const plan = planKitFill(KIT_TEMPLATES['general-midi'], candidates)
    let outcome: Awaited<ReturnType<typeof result.current.fill.apply>> | undefined
    await act(async () => {
      outcome = await result.current.fill.apply(plan.picks, ['808'])
    })
    expect(outcome).toEqual({ filled: [0, 2, 4, 6], complete: true })
    await waitFor(() => expect(keyFile(result, 0)).toBe('samples/808/Kick A.wav'))
    expect(keyFile(result, 2)).toBe('samples/808/Snare A.wav')
    expect(keyFile(result, 4)).toBe('samples/808/Snare B.wav')
    expect(keyFile(result, 6)).toBe('samples/808/Hat A.wav')
    // Keys whose role ran out are left as they were.
    expect(result.current.set.state.info.kit[1]).toBe(KIT_EMPTY)
    expect(result.current.set.state.info.slots).toHaveLength(4)
    expect(result.current.fill.roleOf(0)).toBe('kick')
    expect(result.current.fill.roleOf(1)).toBeUndefined()
  })

  it('reuses the slot of a sample the Set already holds', async () => {
    let kick: LibrarySample | undefined
    const { result } = await renderFill(async (device) => {
      kick = await addSample(device, 'Kick A', 'kick')
    })
    const picks = [kick!.id, ...Array<null>(12).fill(null)]
    await act(async () => {
      await result.current.fill.apply(picks, [])
    })
    await waitFor(() => expect(result.current.set.state.info.slots).toHaveLength(1))
    await act(async () => {
      await result.current.fill.apply(picks, [])
    })
    expect(result.current.set.state.info.slots).toHaveLength(1)
    expect(result.current.set.state.info.kit[0]).toBe(SLOT_MIN)
  })

  it('places nothing when there are too few free slots', async () => {
    let kick: LibrarySample | undefined
    const { result } = await renderFill(async (device) => {
      kick = await addSample(device, 'Kick A', 'kick')
    })
    const bytes = sampleInput(99).md7
    const header = readWavInfo(bytes, bytes.length)
    if (header.status !== 'ok') throw new Error('unreadable')
    act(() =>
      result.current.set.actions.edit((info) => {
        let next = info
        for (let slot = SLOT_MIN; slot <= 359; slot++) {
          next = assignSlot(next, slot, `x/${slot}.wav`, header.info)
        }
        return next
      }),
    )
    let outcome: unknown
    await act(async () => {
      outcome = await result.current.fill.apply([kick!.id, ...Array<null>(12).fill(null)], [])
    })
    expect(outcome).toBe('kit.not-enough-slots')
  })

  it('swaps a key for the next sample of its role, in place when only that key plays it', async () => {
    const kicks: LibrarySample[] = []
    const { result } = await renderFill(async (device) => {
      kicks.push(await addSample(device, 'Kick A', 'kick'))
      kicks.push(await addSample(device, 'Kick B', 'kick'))
      await addSample(device, 'Kick C', 'kick', ['909'])
    })
    await act(async () => {
      await result.current.fill.apply([kicks[0].id, ...Array<null>(12).fill(null)], ['808'])
    })
    await waitFor(() => expect(result.current.fill.roleOf(0)).toBe('kick'))
    let swapped: unknown
    await act(async () => {
      swapped = await result.current.fill.swap(0, { tags: ['808'], notTags: [] })
    })
    expect((swapped as LibrarySample).name).toBe('Kick B')
    await waitFor(() => expect(keyFile(result, 0)).toBe('samples/808/Kick B.wav'))
    expect(result.current.set.state.info.slots).toHaveLength(1)
    // Round again to the first, within the source only.
    await waitFor(() => expect(result.current.set.state.samples.get(kicks[1].id)).toBeTruthy())
    await act(async () => {
      swapped = await result.current.fill.swap(0, { tags: ['808'], notTags: [] })
    })
    expect((swapped as LibrarySample).name).toBe('Kick A')
  })

  it('takes a new slot when another key plays the same one, and says when it can’t swap', async () => {
    let kick: LibrarySample | undefined
    let other: LibrarySample | undefined
    const { result } = await renderFill(async (device) => {
      kick = await addSample(device, 'Kick A', 'kick')
      other = await addSample(device, 'Kick B', 'kick')
      await addSample(device, 'Thing', undefined)
    })
    await act(async () => {
      await result.current.fill.apply([kick!.id, ...Array<null>(12).fill(null)], [])
    })
    await waitFor(() => expect(result.current.set.state.info.kit[0]).toBe(SLOT_MIN))
    act(() => result.current.set.actions.edit((info) => setKitKey(info, 5, SLOT_MIN)))
    let swapped: unknown
    await act(async () => {
      swapped = await result.current.fill.swap(0, { tags: [], notTags: [] })
    })
    expect((swapped as LibrarySample).id).toBe(other!.id)
    await waitFor(() => expect(result.current.set.state.info.kit[0]).toBe(SLOT_MIN + 1))
    expect(result.current.set.state.info.kit[5]).toBe(SLOT_MIN)

    expect(await result.current.fill.swap(1, { tags: [], notTags: [] })).toBe('kit.swap-no-role')
    expect(await result.current.fill.swap(0, { tags: ['909'], notTags: [] })).toBe(
      'kit.swap-no-other',
    )
  })
})

describe('useKitFill swapping by sound', () => {
  it('offers the closest-sounding sample of the role first, then steps further away', async () => {
    const voice = (name: string, samples: Float32Array) =>
      sampleInput(++seed, {
        name,
        tags: ['808'],
        role: 'closed-hat',
        md7: audioWav([samples]),
        md7Info: readOk(audioWav([samples])),
      })
    let from: LibrarySample | undefined
    const { result } = await renderFill(async (device) => {
      from = await device.library.add(voice('Hat 1', drum('closedHat')))
      // In name order the quiet copy of the same hat comes last, but it sounds the closest.
      await device.library.add(voice('Hat 2 open', drum('openHat')))
      await device.library.add(voice('Hat 3 shaker', drum('shaker')))
      await device.library.add(
        voice(
          'Hat 4 quiet',
          drum('closedHat').map((value) => value * 0.5),
        ),
      )
    })
    await act(async () => {
      await result.current.fill.apply([from!.id, ...Array<null>(12).fill(null)], ['808'])
    })
    await waitFor(() => expect(result.current.fill.roleOf(0)).toBe('closed-hat'))
    const names: string[] = []
    for (let step = 0; step < 4; step++) {
      await act(async () => {
        const swapped = await result.current.fill.swap(0, { tags: ['808'], notTags: [] })
        names.push((swapped as LibrarySample).name)
      })
      await waitFor(() => expect(keyFile(result, 0)).toContain(names.at(-1)))
    }
    // Closest to the hat the run started from first, each other one once, then round to the start.
    expect(names[0]).toBe('Hat 4 quiet')
    expect(names.slice(1, 3).sort()).toEqual(['Hat 2 open', 'Hat 3 shaker'])
    expect(names[3]).toBe('Hat 1')
  })
})
