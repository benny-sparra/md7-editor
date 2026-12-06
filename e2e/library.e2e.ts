/**
 * The sound library (docs/plan/sound-library.md): on the Patches screen's DX7 libraries view, search
 * finds a voice across every bank, the arrow keys open it with its MD-7 fit and DX7 settings, a
 * favourite outlasts a reload, and the voice and its bank download as `.syx` files.
 */
import { expect, test, type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const bytes = async (download: Download) => new Uint8Array(await readFile(await download.path()))

test('searches the library, opens a voice, stars it and exports it as .syx', async ({ page }) => {
  await page.goto('/patches?emulator=0')
  await page.getByRole('tab', { name: 'DX7 libraries' }).click()
  const panel = page.getByRole('tabpanel', { name: 'DX7 libraries' })

  // Search covers every bank without loading one.
  await panel.getByRole('searchbox', { name: 'Search voices' }).fill('e.organ 1')
  const list = panel.getByRole('listbox', { name: 'Voices' })
  const organ = list.getByRole('option', { name: 'E.ORGAN 1', exact: true })
  await expect(organ).toHaveCount(1)
  await expect(panel.getByRole('status').filter({ hasText: /voices?$/ })).not.toHaveText('0 voices')

  // The list is one tab stop: focus it and open the first match with the keyboard.
  await list.focus()
  await page.keyboard.press('Home')
  // AMY 01's E.ORGAN 1 is the only match, so Home opens it.
  await expect(organ).toHaveAttribute('aria-selected', 'true')
  await expect(list).toBeFocused()
  await expect(panel.getByRole('region', { name: 'Settings of E.ORGAN 1' })).toBeVisible()
  await expect(panel.getByRole('group', { name: 'MD-7 fit' }).getByRole('listitem')).toHaveText([
    'Keyboard level scaling',
    'Key sync off',
  ])

  // Send is shown, disabled, with its reason.
  const send = panel.getByRole('button', { name: 'Send to MD-7' })
  await expect(send).toBeDisabled()
  await expect(send).toHaveAccessibleDescription(
    'The MD-7 can’t receive patches yet: its firmware reads no MIDI.',
  )

  // A favourite is kept in the browser, so it survives a reload.
  const star = panel.getByRole('button', { name: 'Favourite E.ORGAN 1' })
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await page.getByRole('tab', { name: 'DX7 libraries' }).click()
  await panel.getByRole('switch', { name: 'Favourites only' }).check()
  await expect(list.getByRole('option')).toHaveCount(1)
  await list.getByRole('option', { name: 'E.ORGAN 1' }).click()
  await expect(panel.getByRole('button', { name: 'Favourite E.ORGAN 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // The voice exports as a DX7 single-voice dump, its bank as the 32-voice file.
  const voiceDownload = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Export voice' }).click()
  const voice = await voiceDownload
  expect(voice.suggestedFilename()).toBe('E.ORGAN 1.syx')
  const voiceBytes = await bytes(voice)
  expect(voiceBytes).toHaveLength(163)
  expect([...voiceBytes.subarray(0, 6)]).toEqual([0xf0, 0x43, 0x00, 0x00, 0x01, 0x1b])

  const bankDownload = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Export bank' }).click()
  const bank = await bankDownload
  expect(bank.suggestedFilename()).toBe('AMY 01.syx')
  const bankBytes = await bytes(bank)
  expect(bankBytes).toHaveLength(4104)
  expect([...bankBytes.subarray(0, 6)]).toEqual([0xf0, 0x43, 0x00, 0x09, 0x20, 0x00])
  expect(bankBytes).toEqual(new Uint8Array(await readFile('public/patch-library/amy/amy-01.syx')))
})
