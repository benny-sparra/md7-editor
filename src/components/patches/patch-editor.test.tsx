/**
 * Saving patches to the MD-7 from the editor and from the list: the whole app against a virtual
 * MD-7 whose SD card answers over USB. `patches-screen.test.tsx` covers the rest of the screen.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice } from '@/hooks/test/fake-device'
import { MemoryCardStore } from '@/lib/card/memory-card-store'
import { DeviceProvider } from '@/lib/device/device-provider'
import { giveCard } from '@/lib/device/virtual-md7-card'
import { PATCHES_PATH } from '@/lib/patches/card-patches'
import { junoFactoryPatch, junoToHex } from '@/lib/patches/juno'
import { junoToAmy } from '@/lib/patches/juno-amy'
import { typicalCard } from '@/test/fixtures/cards'
import { backToPatches } from '@/test/open-patch'
import '@/test/all-screens'

const CUTOFF_9 = junoToAmy({ ...junoFactoryPatch(0), vcfFreq: 9 })
const OTHER = '128 v0a1Z'
/** Reads and writes its card, and plays edited patches. */
const PLAYS_PATCHES = 3 | 64

const encode = (text: string) => new TextEncoder().encode(text)

/** Opens the app at `address`, by default with the first Juno patch in the editor. */
async function open({
  address = '/patches?edit=0',
  patches,
  capabilities = PLAYS_PATCHES,
  withMd7 = true,
  edited = [] as readonly number[],
}: {
  address?: string
  /** The MD-7's `patches.txt`. */
  patches?: string
  capabilities?: number
  withMd7?: boolean
  /** Juno patches edited before, never saved. */
  edited?: readonly number[]
} = {}) {
  const folder = new MemoryCardStore(typicalCard().files)
  const device = fakeDevice({ seedSet: true, card: folder })
  for (const index of edited) {
    const juno = junoToHex({ ...junoFactoryPatch(index), vcfFreq: 9 })
    device.patchMeta.items.set(index, { index, favourite: false, tags: [], juno })
  }
  const files: Record<string, Uint8Array> =
    patches === undefined ? {} : { [PATCHES_PATH]: encode(patches) }
  const unit = giveCard(device.md7, { capabilities, delayMs: 0, files })
  if (!withMd7) device.md7.disconnect()
  window.history.replaceState(null, '', address)
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  await screen.findByRole('toolbar', { name: 'Keyboard keys' }, { timeout: 10_000 })
  // A short list, as looking through every patch for a button is slow.
  const search = screen.queryByRole('searchbox', { name: 'Search patches and tags' })
  if (search) fireEvent.change(search, { target: { value: 'Brass S' } })
  const onCard = () => {
    const bytes = unit.files.get(PATCHES_PATH)
    return bytes && new TextDecoder().decode(bytes)
  }
  return { device, folder, unit, onCard, user: userEvent.setup() }
}

const turnCutoff = (value: number) =>
  fireEvent.change(
    within(screen.getByRole('group', { name: 'VCF' })).getByRole('slider', { name: 'Cutoff' }),
    { target: { value: String(value) } },
  )

/** The Save button, once the app has heard from the MD-7 and says `note`. */
const saveButton = (name: string, note: string) =>
  screen.findByRole('button', { name, description: note }, { timeout: 5000 })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('saving from a patch’s editor', () => {
  it('saves only that patch over USB, from the keyboard, and says where it stands', async () => {
    const { device, onCard, user } = await open({
      patches: `MD7-PATCHES 1\n${OTHER}\n`,
      edited: [5],
    })
    const off = await saveButton('Save to MD-7', 'No changes')
    expect(off.getAttribute('aria-disabled')).toBe('true')
    // Nothing has happened, so only screen readers hear why it's off.
    expect(screen.getByText('No changes', { selector: '[role=status] *' }).className).toBe(
      'sr-only',
    )

    turnCutoff(9)
    const save = await saveButton('Save to MD-7', 'Not on the MD-7 yet')
    expect(save.hasAttribute('aria-disabled')).toBe(false)
    save.focus()
    await user.keyboard('{Enter}')
    await saveButton('Saved', 'On the MD-7’s card')
    // Patch 5's edit waits, and the one from elsewhere stays.
    expect(onCard()).toBe(`MD7-PATCHES 1\n0 ${CUTOFF_9}\n${OTHER}\n`)
    expect(document.activeElement).toBe(save)
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(device.patchMeta.items.get(0)?.saved).toBe(CUTOFF_9))

    // Another change can be saved without a question, as the card's version is this browser's.
    turnCutoff(10)
    await user.click(await saveButton('Save to MD-7', 'Not on the MD-7 yet'))
    await saveButton('Saved', 'On the MD-7’s card')
    expect(onCard()).toContain(`0 ${junoToAmy({ ...junoFactoryPatch(0), vcfFreq: 10 })}\n`)
  })

  it('takes a reset patch off the card, so the MD-7 plays the factory one', async () => {
    const { onCard, user } = await open({ edited: [0] })
    await user.click(await saveButton('Save to MD-7', 'Not on the MD-7 yet'))
    await saveButton('Saved', 'On the MD-7’s card')
    await user.click(screen.getByRole('button', { name: 'Reset' }))
    await user.click(await saveButton('Save to MD-7', 'Not on the MD-7 yet'))
    await waitFor(() => expect(onCard()).toBe('MD7-PATCHES 1\n'))
  })

  it('asks before replacing a version from somewhere else, starting on the safe answer', async () => {
    const theirs = 'MD7-PATCHES 1\n0 v0a0.3Z\n'
    const { onCard, user } = await open({ patches: theirs, edited: [0] })
    const save = await saveButton('Save to MD-7', 'Not on the MD-7 yet')
    save.focus()
    await user.keyboard('{Enter}')
    const question = await screen.findByRole('dialog', {
      name: 'The MD-7 has a different version',
      description: /saved to the card from somewhere else\. No other patch is affected\./,
    })
    expect(document.activeElement).toBe(
      within(question).getByRole('button', { name: 'Keep the MD-7’s' }),
    )
    expect(onCard()).toBe(theirs)

    // Escape keeps the card's, and the edit still waits here.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onCard()).toBe(theirs)
    expect(document.activeElement).toBe(save)
    await saveButton('Save to MD-7', 'Not on the MD-7 yet')

    await user.keyboard('{Enter}')
    await screen.findByRole('dialog', { name: 'The MD-7 has a different version' })
    await user.tab()
    await user.keyboard('{Enter}')
    await saveButton('Saved', 'On the MD-7’s card')
    expect(onCard()).toBe(`MD7-PATCHES 1\n0 ${CUTOFF_9}\n`)
    expect(document.activeElement).toBe(save)
  })

  it('keeps an edit here with no MD-7, and saves it once there is one', async () => {
    const { device, onCard, user } = await open({ withMd7: false, edited: [0] })
    const note = 'Kept in this browser. Connect the MD-7 by USB.'
    await user.click(await saveButton('Save to MD-7', note))
    await saveButton('Save to MD-7', note)
    expect(onCard()).toBeUndefined()

    act(() => device.md7.reconnect())
    await user.click(await saveButton('Save to MD-7', 'Not on the MD-7 yet'))
    await saveButton('Saved', 'On the MD-7’s card')
  })

  it('can’t save to firmware that wouldn’t play it, and leaves the card alone', async () => {
    const { onCard, user } = await open({ capabilities: 3, edited: [0] })
    // Pressed before the app has made sure what the firmware can do.
    await user.click(await saveButton('Save to MD-7', 'Not on the MD-7 yet'))
    const note = 'This MD-7’s firmware can’t play saved edits yet'
    const save = await saveButton('Save to MD-7', note)
    expect(save.getAttribute('aria-disabled')).toBe('true')
    expect(onCard()).toBeUndefined()
  })

  it('says a save failed, with the reason, and tries again', async () => {
    const { unit, onCard, user } = await open({ edited: [0] })
    const save = await saveButton('Save to MD-7', 'Not on the MD-7 yet')
    unit.loseRequest = ({ command }) => String(command).startsWith('WRITE')
    const failing = vi.spyOn(unit.files, 'set').mockImplementation(() => {
      throw new Error('full')
    })
    await user.click(save)
    await saveButton('Try again', 'Not saved. Your edit is safe in this browser.')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(onCard()).toBeUndefined()

    unit.loseRequest = () => false
    failing.mockRestore()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    await saveButton('Saved', 'On the MD-7’s card')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('saves to a card in a reader from the menu', async () => {
    const { folder, onCard, user } = await open({ edited: [0, 5] })
    await saveButton('Save to MD-7', 'Not on the MD-7 yet')
    screen.getByRole('button', { name: 'Other ways to save' }).focus()
    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('menuitem', { name: 'Save to a card in a reader…' }))
    await screen.findByText(/^Edited patches saved\. Eject the card/)
    const text = new TextDecoder().decode(await folder.read(PATCHES_PATH))
    expect(text).toBe(`MD7-PATCHES 1\n0 ${CUTOFF_9}\n`)
    expect(onCard()).toBeUndefined()
  })
})

describe('saving every edit from the list', () => {
  it('counts what’s waiting, saves it at once, and asks only about the ones from elsewhere', async () => {
    const { onCard, user } = await open({
      address: '/patches',
      patches: `MD7-PATCHES 1\n1 v0a0.3Z\n${OTHER}\n`,
      edited: [0, 1, 2],
    })
    await user.click(await saveButton('Save 3 edits', 'Not on the MD-7 yet'))
    const question = await screen.findByRole('dialog', { name: 'The MD-7 has a different version' })
    expect(within(question).getByRole('listitem').textContent).toBe('Juno A12 Brass Swell')
    const lines = () => onCard()?.split('\n').slice(1, -1)
    expect(lines()?.map((line) => line.split(' ')[0])).toEqual(['0', '1', '2', '128'])
    expect(lines()?.[1]).toBe('1 v0a0.3Z')
    await saveButton('Save 1 edit', 'Not on the MD-7 yet')

    await user.click(within(question).getByRole('button', { name: 'Replace it' }))
    const none = await saveButton('No edits to save', 'On the MD-7’s card')
    expect(none.getAttribute('aria-disabled')).toBe('true')
    expect(lines()?.[1]).not.toBe('1 v0a0.3Z')
    expect(lines()?.[3]).toBe(OTHER)
  })

  it('makes the card match this browser from the menu, saying what goes', async () => {
    const { folder, user } = await open({ address: '/patches', edited: [0] })
    await folder.write(PATCHES_PATH, encode(`MD7-PATCHES 1\n${OTHER}\n`))
    await saveButton('Save 1 edit', 'Not on the MD-7 yet')
    await user.click(screen.getByRole('button', { name: 'Other ways to save' }))
    await user.click(screen.getByRole('menuitem', { name: 'Make the card match this browser…' }))
    const plan = await screen.findByRole('dialog', { name: /^Save edited patches to / })
    const going = within(plan).getByRole('region', { name: 'Going back to the factory sound' })
    expect(within(going).getByText('DX7 BRASS 1')).toBeTruthy()
    await user.click(within(plan).getByRole('button', { name: 'Save to card' }))
    await screen.findByText(/^Edited patches saved/)
    const text = new TextDecoder().decode(await folder.read(PATCHES_PATH))
    expect(text).toBe(`MD7-PATCHES 1\n0 ${CUTOFF_9}\n`)
    await screen.findByRole('button', { name: 'No edits to save' })
  })

  it('remembers an edit saved from the editor', async () => {
    const { onCard, user } = await open({ edited: [0, 1] })
    await user.click(await saveButton('Save to MD-7', 'Not on the MD-7 yet'))
    await saveButton('Saved', 'On the MD-7’s card')
    await backToPatches(user)
    await saveButton('Save 1 edit', 'Not on the MD-7 yet')
    expect(onCard()).toBe(`MD7-PATCHES 1\n0 ${CUTOFF_9}\n`)
  })
})
