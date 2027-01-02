/**
 * Making the card's `patches.txt` match this browser: the dialogs with a real card hook, over an
 * in-memory card or a virtual MD-7. `e2e/patches.e2e.ts` covers it on the Synth screen.
 */
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { fakeDevice, withDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { useCard } from '@/hooks/use-card'
import { CardStoreError } from '@/lib/card/card-store'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { PATCHES_PATH, type EditedPatch } from '@/lib/patches/card-patches'
import { FACTORY_PATCHES } from '@/lib/patches/factory'
import { typicalCard } from '@/test/fixtures/cards'
import { CardError } from '@/components/card/card-gate'
import { useMatchCard } from './match-card'

const JUNO: EditedPatch = { index: 0, name: 'Juno A11 Brass Set 1', wire: 'v0a0.5Z' }
const DX7: EditedPatch = { index: 128, name: 'DX7 BRASS 1', wire: 'v2a0.5Z' }

const nameOf = (index: number) => FACTORY_PATCHES[index].name

function Harness({ edited, onSaved }: { edited: EditedPatch[]; onSaved: () => void }) {
  const card = useCard()
  const { start, dialogs } = useMatchCard({ card, nameOf, edited, onSaved })
  return (
    <>
      <CardError card={card} />
      <button type="button" disabled={card.state.busy !== null} onClick={start}>
        Match
      </button>
      {dialogs}
    </>
  )
}

const renderButton = (device: FakeDevice, edited = [JUNO], onSaved = vi.fn()) => {
  render(<Harness edited={edited} onSaved={onSaved} />, { wrapper: withDevice(device) })
  return onSaved
}

const pressSave = () => userEvent.setup().click(screen.getByRole('button', { name: 'Match' }))

const planDialog = async () =>
  within(await screen.findByRole('dialog', { name: /^Save edited patches to / }))

/** Presses the button, opens the card that `way`, and returns the dialog that follows. */
async function openDialog(way: 'Choose card…' | 'Send over USB' = 'Choose card…') {
  await pressSave()
  const insert = within(screen.getByRole('dialog', { name: 'Get your SD card ready' }))
  await userEvent.setup().click(insert.getByRole('button', { name: way }))
  return planDialog()
}

const cardWith = (patches?: string) =>
  new MemoryCardStore([
    ...typicalCard().files,
    ...(patches === undefined ? [] : [[PATCHES_PATH, patches] as [string, string]]),
  ])
const text = async (card: MemoryCardStore) =>
  new TextDecoder().decode(await card.read(PATCHES_PATH))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useMatchCard', () => {
  it('asks for the card, says what changes, and writes the edits from the keyboard', async () => {
    const card = cardWith()
    const onSaved = renderButton(fakeDevice({ card }))
    const dialog = await openDialog()
    const saving = dialog.getByRole('region', { name: 'Your versions to save' })
    expect(within(saving).getByText('Juno A11 Brass Set 1')).toBeTruthy()
    expect(dialog.getByText(/Older firmware plays the factory ones/)).toBeTruthy()
    expect(await card.exists(PATCHES_PATH)).toBe(false)

    dialog.getByRole('button', { name: 'Save to card' }).focus()
    await userEvent.setup().keyboard('{Enter}')
    await screen.findByText(/^Edited patches saved\. Eject the card/)
    expect(await text(card)).toBe('MD7-PATCHES 1\n0 v0a0.5Z\n')
    expect(await card.exists(`${PATCHES_PATH}.tmp`)).toBe(false)
    expect(onSaved).toHaveBeenCalledExactlyOnceWith([JUNO])

    // Again, with the card still open: there's nothing new, and the button says why it's off.
    await pressSave()
    const confirm = (await planDialog()).getByRole<HTMLButtonElement>('button', {
      name: 'Save to card',
      description: /^Nothing to save/,
    })
    expect(confirm.disabled).toBe(true)
  })

  it('lists patches the card has and this browser doesn’t before removing them', async () => {
    const card = cardWith('MD7-PATCHES 1\n0 v0a0.5Z\n128 v0a1Z\n')
    renderButton(fakeDevice({ card }))
    const dialog = await openDialog()
    const going = dialog.getByRole('region', { name: 'Going back to the factory sound' })
    expect(within(going).getByText('DX7 BRASS 1')).toBeTruthy()
    expect(dialog.getByText('1 more is already on the card.')).toBeTruthy()
    await userEvent.setup().click(dialog.getByRole('button', { name: 'Save to card' }))
    await screen.findByText(/^Edited patches saved/)
    expect(await text(card)).toBe('MD7-PATCHES 1\n0 v0a0.5Z\n')
  })

  it('warns before replacing a patches.txt that isn’t its own', async () => {
    const card = cardWith('shopping')
    renderButton(fakeDevice({ card }))
    const dialog = await openDialog()
    expect(dialog.getByText(/isn’t from this editor\. Saving replaces it/)).toBeTruthy()
    await userEvent.setup().click(dialog.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await text(card)).toBe('shopping')
  })

  it('opens nothing when no card is chosen', async () => {
    renderButton(fakeDevice())
    await pressSave()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Choose card…' }))
    await screen.findByRole('button', { name: 'Match' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says so when the card can’t be written', async () => {
    const card = cardWith()
    renderButton(fakeDevice({ card }))
    const dialog = await openDialog()
    vi.spyOn(card, 'write').mockRejectedValue(new CardStoreError('quota', PATCHES_PATH))
    await userEvent.setup().click(dialog.getByRole('button', { name: 'Save to card' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Couldn’t read or save the edited patches on the card.')
    expect(screen.queryByText(/^Edited patches saved/)).toBeNull()
  })

  it.each([
    { capabilities: 3 | 64, plays: true },
    { capabilities: 3, plays: false },
  ])('saves over USB in one sync, with firmware that plays them: $plays', async (firmware) => {
    const device = fakeDevice()
    const unit = giveCard(device.md7, { delayMs: 0, capabilities: firmware.capabilities })
    renderButton(device, [DX7, JUNO])
    const dialog = await openDialog('Send over USB')
    expect(dialog.queryByText(/firmware doesn’t read edited patches/) === null).toBe(firmware.plays)
    await userEvent.setup().click(dialog.getByRole('button', { name: 'Save to card' }))
    await screen.findByText('Edited patches saved to the MD-7’s card.')
    expect(new TextDecoder().decode(unit.files.get(PATCHES_PATH))).toBe(
      'MD7-PATCHES 1\n0 v0a0.5Z\n128 v2a0.5Z\n',
    )
    expect(unit.requests.filter(({ command }) => command === 'syncBegin')).toHaveLength(1)
    expect(unit.syncing).toBe(false)
  })
})
