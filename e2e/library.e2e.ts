/**
 * The sound library (docs/plan/sound-library.md): on the Patches screen's DX7 libraries view, the
 * collections and banks down the side choose the voices, search finds a voice across every bank,
 * its name folds out its MD-7 fit and DX7 settings, a favourite outlasts a reload, and the voice
 * and its bank download as `.syx` files.
 */
import { expect, test, type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const bytes = async (download: Download) => new Uint8Array(await readFile(await download.path()))

test('chooses a bank, finds a voice, stars it and exports it as .syx', async ({ page }) => {
  await page.goto('/patches?emulator=0')
  await page.getByRole('tab', { name: 'DX7 libraries' }).click()
  const panel = page.getByRole('tabpanel', { name: 'DX7 libraries' })
  const banks = panel.getByRole('tree', { name: 'Collections and banks' })
  const count = panel.getByRole('status').filter({ hasText: /voices?$/ })
  await expect(count).toHaveText('1,171 voices')
  await expect(banks.getByRole('treeitem')).toHaveCount(3)

  // The sidebar is one tab stop: the arrow keys move and open, Enter chooses.
  await banks.getByRole('treeitem', { name: /^All/ }).focus()
  await page.keyboard.press('End')
  const amy = banks.getByRole('treeitem', { name: 'AMY 896' })
  await expect(amy).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(count).toHaveText('896 voices')
  await expect(amy).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(banks.getByRole('treeitem', { name: /^AMY 01/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(count).toHaveText('32 voices')
  const table = panel.getByRole('table', { name: 'Voices' })
  await expect(table.getByRole('columnheader', { name: 'Bank' })).toHaveCount(0)

  // The sidebar scrolls on its own, so the table stays in view.
  const top = await table.boundingBox()
  expect(top!.y).toBeLessThan(page.viewportSize()!.height)

  // Search, above the banks, covers every bank without loading one, so it goes back to All.
  await panel.getByRole('searchbox', { name: 'Search voices' }).fill('e.organ 1')
  await expect(banks.getByRole('treeitem', { name: /^All/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(banks.getByRole('treeitem', { name: 'AMY 1', exact: true })).toBeVisible()
  const name = table.getByRole('button', { name: 'E.ORGAN 1: settings' })
  await expect(name).toHaveCount(1)
  await expect(table.getByRole('row', { name: /E\.ORGAN 1/ })).toContainText('2 ignored')

  // The name folds out the voice beneath its row.
  await name.click()
  await expect(name).toHaveAttribute('aria-expanded', 'true')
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
  await expect(count).toHaveText('1 voice')
  await expect(panel.getByRole('button', { name: 'Favourite E.ORGAN 1' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await table.getByRole('button', { name: 'E.ORGAN 1: settings' }).click()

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
