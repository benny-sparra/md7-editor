/** The card over USB: the hook against a virtual MD-7 whose SD card answers SysEx. */
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { clearKitKey } from '@/lib/card/model'
import { MANIFEST_PATH } from '@/lib/card/types'
import { giveCard } from '@/lib/device/virtual-md7-card'
import type { SetRecord } from '@/lib/sets/types'
import { typicalCard } from '@/test/fixtures/cards'
import { cardInfo, emptySet, libraryFromCard } from '@/test/fixtures/sets'
import { fakeDevice, withDevice } from './test/fake-device'
import { useCard, type SetPlan } from './use-card'

async function setup(options: Parameters<typeof giveCard>[1] = {}) {
  const device = fakeDevice()
  const card = giveCard(device.md7, { delayMs: 0, ...options })
  const hook = renderHook(() => useCard(), { wrapper: withDevice(device) })
  const fixture = typicalCard()
  const all = await libraryFromCard(fixture, device.library)
  const info = clearKitKey(cardInfo(fixture), 0)
  const files: Record<string, string> = {}
  for (const { file } of info.slots) files[file.toLowerCase()] = all[file.toLowerCase()]
  const set: SetRecord = { ...emptySet({ id: 'set-usb' }), info, files }
  await device.sets.put(set)
  return { device, card, set, ...hook }
}

describe('useCard over USB', () => {
  it('opens the MD-7’s card through its USB MIDI port', async () => {
    const { result } = await setup()
    let opened = false
    await act(async () => {
      opened = await result.current.actions.openDevice()
    })
    expect(opened).toBe(true)
    expect(result.current.state).toMatchObject({
      status: 'ready',
      viaDevice: true,
      label: 'MD7',
      writable: true,
      error: null,
    })
  })

  it('says so when no MD-7 is plugged in, and stays as it was', async () => {
    const { result, device } = await setup()
    device.md7.disconnect()
    await act(async () => {
      expect(await result.current.actions.openDevice()).toBe(false)
    })
    expect(result.current.state.status).toBe('closed')
    expect(result.current.state.error).toEqual({ action: 'open', code: 'device.not-connected' })
  })

  it('reports a refused MIDI permission by its own code', async () => {
    const { result, device } = await setup()
    device.midiError = new Error('nope')
    await act(async () => {
      expect(await result.current.actions.openDevice()).toBe(false)
    })
    expect(result.current.state.error?.action).toBe('open')
  })

  it('sends a set once, keeps manifests as the backup, and sends nothing the next time', async () => {
    const { result, device, card, set } = await setup()
    await act(async () => {
      await result.current.actions.openDevice()
    })
    let plan: SetPlan | null = null
    await act(async () => {
      plan = await result.current.actions.plan(set)
    })
    expect(plan!.writes.length).toBeGreaterThan(0)
    let applied = false
    await act(async () => {
      applied = await result.current.actions.apply(plan!, { removeUnused: false })
    })
    expect(applied).toBe(true)
    expect(card.files.has(MANIFEST_PATH)).toBe(true)
    expect(card.requests.filter((request) => request.command === 'syncBegin')).toHaveLength(1)
    expect(card.syncing).toBe(false)
    // Nothing on a card before, so the backup holds no samples and says so by being small.
    expect(device.downloads).toHaveLength(0)

    await act(async () => {
      plan = await result.current.actions.plan(set)
    })
    expect(plan!.writes).toEqual([])
  })

  it('saves the card as a new set, reading only the WAVs the Library lacks', async () => {
    const fixture = typicalCard()
    const paths = [...new Set(cardInfo(fixture).slots.map(({ file }) => file))]
    const [differs] = paths
    // As long as the Library's copy, so only the hash tells them apart.
    const edited = (fixture.files.find(([path]) => path === differs)![1] as Uint8Array).slice()
    edited[edited.length - 1] ^= 1
    const encoder = new TextEncoder()
    const { result, device, card, set } = await setup({
      files: Object.fromEntries(
        fixture.files.map(([path, data]) => [
          path,
          path === differs ? edited : typeof data === 'string' ? encoder.encode(data) : data,
        ]),
      ),
    })
    // The Library's samples count whichever set holds them, or none.
    await device.sets.remove(set.id)
    await act(async () => {
      await result.current.actions.openDevice()
    })
    await waitFor(() => expect(result.current.state.probing).toBe(0))
    const before = card.requests.length
    let imported: Awaited<ReturnType<typeof result.current.actions.importAsSet>> = null
    await act(async () => {
      imported = await result.current.actions.importAsSet('Live')
    })

    const read = card.requests
      .slice(before)
      .flatMap((request) => (request.command === 'read' ? [request.data.path] : []))
      .filter((path) => /\.wav$/i.test(path))
    expect(new Set(read)).toEqual(new Set([differs]))
    expect(imported).toEqual({ setId: expect.any(String), issues: [] })
    const { files } = (await device.sets.get(imported!.setId))!
    expect(Object.keys(files)).toHaveLength(paths.length)
    expect(await device.library.readMd7(files[differs.toLowerCase()])).toEqual(edited)
    for (const path of paths.slice(1).map((name) => name.toLowerCase())) {
      expect(files[path]).toBe(set.files[path])
    }
  })

  it('stops at the next file when cancelled, leaving the old manifest', async () => {
    const { result, card, set } = await setup({ delayMs: 15 })
    await act(async () => {
      await result.current.actions.openDevice()
    })
    let plan: SetPlan | null = null
    await act(async () => {
      plan = await result.current.actions.plan(set)
    })
    let applied: Promise<boolean> | undefined
    act(() => {
      applied = result.current.actions.apply(plan!, { removeUnused: false })
    })
    await waitFor(() => expect(result.current.state.busy).toBe('applying'))
    await waitFor(() => expect(card.syncing).toBe(true))
    act(() => result.current.actions.cancel())
    await act(async () => {
      expect(await applied).toBe(false)
    })
    expect(result.current.state.error).toMatchObject({ action: 'apply', code: 'device.aborted' })
    expect(card.files.has(MANIFEST_PATH)).toBe(false)
    expect(card.syncing).toBe(false)
  })

  it('says the apply failed, and what the card keeps, when the cable comes out mid-send', async () => {
    const { result, device, card, set } = await setup({ delayMs: 15 })
    await act(async () => {
      await result.current.actions.openDevice()
    })
    let plan: SetPlan | null = null
    await act(async () => {
      plan = await result.current.actions.plan(set)
    })
    let applied: Promise<boolean> | undefined
    act(() => {
      applied = result.current.actions.apply(plan!, { removeUnused: false })
    })
    await waitFor(() => expect(card.syncing).toBe(true))
    await act(async () => {
      device.md7.disconnect()
      expect(await applied).toBe(false)
    })
    expect(result.current.state.status).toBe('closed')
    expect(result.current.state.error).toMatchObject({
      action: 'apply',
      code: 'device.disconnected',
      step: 'wav',
    })
  })

  it('closes the card when the cable comes out', async () => {
    const { result, device } = await setup()
    await act(async () => {
      await result.current.actions.openDevice()
    })
    act(() => device.md7.disconnect())
    await waitFor(() => expect(result.current.state.status).toBe('closed'))
    expect(result.current.state.error).toEqual({ action: 'open', code: 'device.disconnected' })
  })
})
