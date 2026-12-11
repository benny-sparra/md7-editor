import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '@/App'
import { fakeDevice, type FakeDevice } from '@/hooks/test/fake-device'
import { DeviceProvider } from '@/lib/device/device-provider'
import { dx7FactoryVoice, dx7FromHex, dx7ToHex } from '@/lib/patches/dx7'
import { dx7ToAmy } from '@/lib/patches/dx7-amy'

const voice = dx7FactoryVoice(128)

function deviceWithPatch() {
  const device = fakeDevice()
  device.myPatches.items.set('a', {
    id: 'a',
    name: 'My Brass',
    synth: 'dx7',
    original: dx7ToHex(voice),
    favourite: false,
    tags: [],
    addedAt: 1,
  })
  return device
}

async function openMyPatches(device: FakeDevice) {
  window.history.replaceState(null, '', '/patches')
  render(
    <DeviceProvider device={device}>
      <App />
    </DeviceProvider>,
  )
  const user = userEvent.setup()
  const tabs = await screen.findByRole('tablist', { name: 'Patch banks' }, { timeout: 10_000 })
  await user.click(within(tabs).getByRole('tab', { name: /^My patches/ }))
  return user
}

const menuItem = async (user: ReturnType<typeof userEvent.setup>, name: string, item: string) => {
  await user.click(screen.getByRole('button', { name: `Actions for ${name}` }))
  const menu = screen.getByRole('menu', { name: `Actions for ${name}` })
  await user.click(within(menu).getByRole('menuitem', { name: item }))
}

vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('My patches', () => {
  it('says how to add one while there are none', async () => {
    await openMyPatches(fakeDevice())
    expect(screen.getByText(/^No patches of your own yet\./)).toBeTruthy()
  })

  it('plays a patch, saves a change to it and resets to the copy', async () => {
    const device = deviceWithPatch()
    const user = await openMyPatches(device)
    await user.click(await screen.findByRole('button', { name: 'Play My Brass' }))
    await waitFor(() => expect(device.synth.patches).toEqual([dx7ToAmy(voice)]))

    await user.click(screen.getByRole('button', { name: 'My Brass: settings and tags' }))
    const settings = screen.getByRole('region', { name: 'Settings of My Brass' })
    const [feedback] = within(settings).getAllByRole('slider', { name: 'Feedback' })
    const turned = voice.feedback === 0 ? 1 : 0
    fireEvent.change(feedback, { target: { value: String(turned) } })
    await waitFor(() => {
      const saved = device.myPatches.items.get('a')?.edit
      expect(saved && dx7FromHex(saved)?.feedback).toBe(turned)
    })

    await user.click(within(settings).getByRole('button', { name: 'Reset to copy' }))
    const confirm = screen.getByRole('dialog', { name: 'Reset My Brass?' })
    await user.click(within(confirm).getByRole('button', { name: 'Reset to copy' }))
    await waitFor(() => expect(device.myPatches.items.get('a')?.edit).toBeUndefined())
  })

  it('can’t be played on the MD-7, and the keys say why', async () => {
    const device = deviceWithPatch()
    const user = await openMyPatches(device)
    await user.click(await screen.findByRole('button', { name: 'My Brass: settings and tags' }))
    await user.click(screen.getByRole('button', { name: 'Keyboard' }))
    const keyboard = await screen.findByRole(
      'complementary',
      { name: 'Keyboard' },
      { timeout: 10_000 },
    )
    await user.click(await within(keyboard).findByRole('radio', { name: 'MD-7' }))
    const key = within(keyboard).getByRole('button', { name: 'Key C4' })
    expect(key.getAttribute('aria-disabled')).toBe('true')
    expect(
      document.getElementById(key.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toMatch(/^My Brass is one of your own patches, which the MD-7 can’t play\./)
    device.midi.sent.length = 0
    fireEvent.keyDown(key, { code: 'KeyA' })
    expect(key.hasAttribute('data-held')).toBe(false)
    expect(device.midi.sent).toEqual([])

    await user.click(within(keyboard).getByRole('radio', { name: 'Browser' }))
    expect(key.getAttribute('aria-disabled')).toBeNull()
  })

  it('renames and removes a patch from its menu', async () => {
    const device = deviceWithPatch()
    const user = await openMyPatches(device)
    await screen.findByRole('button', { name: 'Play My Brass' })

    await menuItem(user, 'My Brass', 'Rename…')
    const field = screen.getByRole('textbox', { name: 'Name' })
    expect(document.activeElement).toBe(field)
    await user.clear(field)
    await user.type(field, 'Horns{Enter}')
    await waitFor(() => expect(device.myPatches.items.get('a')?.name).toBe('Horns'))

    await menuItem(user, 'Horns', 'Remove…')
    const confirm = screen.getByRole('dialog', { name: 'Remove Horns?' })
    await user.click(within(confirm).getByRole('button', { name: 'Remove patch' }))
    await waitFor(() => expect(device.myPatches.items.size).toBe(0))
    expect(screen.getByText(/^No patches of your own yet\./)).toBeTruthy()
    await waitFor(() => expect(document.activeElement?.getAttribute('role')).toBe('tabpanel'))
  })

  it('is found by the search, with the factory patches', async () => {
    const user = await openMyPatches(deviceWithPatch())
    await user.type(screen.getByRole('searchbox', { name: 'Search patches' }), 'my brass')
    expect(screen.getByRole('button', { name: 'Play My Brass' })).toBeTruthy()
    expect(screen.getByText('1 patch')).toBeTruthy()
  })
})
