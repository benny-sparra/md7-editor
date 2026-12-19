/**
 * The sound library (docs/plan/sound-library.md): on the Patches screen's DX7 libraries view, the
 * collections and banks down the side choose the voices, search finds a voice across every bank,
 * its name folds out its DX7 settings and, behind a button, the settings the MD-7 ignores, a
 * favourite outlasts a reload, and the row's menu downloads the voice and its bank as `.syx` files.
 */
import { expect, test, type Download } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { openDetails } from './support/patches.ts'

const bytes = async (download: Download) => new Uint8Array(await readFile(await download.path()))

test('chooses a bank, finds a voice, stars it and exports it as .syx', async ({ page }) => {
  await page.goto('/patches?emulator=0')
  await page.getByRole('tab', { name: 'DX7 libraries' }).click()
  const panel = page.getByRole('tabpanel', { name: 'DX7 libraries' })
  const banks = panel.getByRole('tree', { name: 'Collections and banks' })
  const count = panel.getByRole('status').filter({ hasText: /voices?$/ })
  await expect(count).toHaveText('339 voices')
  await expect(banks.getByRole('treeitem')).toHaveCount(3)

  // The sidebar is one tab stop: the arrow keys move and open, Enter chooses.
  await banks.getByRole('treeitem', { name: /^All/ }).focus()
  await page.keyboard.press('End')
  const amy = banks.getByRole('treeitem', { name: 'AMY 64' })
  await expect(amy).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(count).toHaveText('64 voices')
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
  await panel.getByRole('searchbox', { name: 'Search voices' }).fill('60-s organ')
  await expect(banks.getByRole('treeitem', { name: /^All/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(banks.getByRole('treeitem', { name: 'AMY 1', exact: true })).toBeVisible()
  const name = table.getByRole('button', { name: '60-S ORGAN: settings' })
  await expect(name).toHaveCount(1)
  await expect(table.getByRole('row', { name: /60-S ORGAN/ })).toContainText('1 ignored')

  // The name folds out the voice beneath its row.
  await name.click()
  await expect(name).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('region', { name: 'Settings of 60-S ORGAN' })).toBeVisible()
  // The settings the MD-7 ignores are behind a button.
  const ignored = panel.getByRole('button', { name: '1 setting the MD-7 ignores' })
  await ignored.click()
  await expect(ignored).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('listitem').filter({ hasText: /^LFO delay$/ })).toHaveText([
    'LFO delay',
  ])

  // The close icon folds it away again.
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(name).toHaveAttribute('aria-expanded', 'false')
  await expect(name).toBeFocused()

  // Send is in the row's menu, disabled, with its reason.
  const menu = table.getByRole('button', { name: 'Actions for 60-S ORGAN' })
  await menu.click()
  const send = page.getByRole('menuitem', { name: 'Send to MD-7' })
  await expect(send).toHaveAttribute('aria-disabled', 'true')
  await expect(send).toHaveAccessibleDescription(
    'The MD-7 can’t receive patches yet: its firmware reads no MIDI.',
  )
  await page.keyboard.press('Escape')

  // A favourite is kept in the browser, so it survives a reload.
  const star = panel.getByRole('button', { name: 'Favourite 60-S ORGAN' })
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await page.getByRole('tab', { name: 'DX7 libraries' }).click()
  await panel.getByRole('switch', { name: 'Favourites only' }).check()
  await expect(count).toHaveText('1 voice')
  await expect(panel.getByRole('button', { name: 'Favourite 60-S ORGAN' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // The voice exports as a DX7 single-voice dump, its bank as the 32-voice file.
  const voiceDownload = page.waitForEvent('download')
  await menu.click()
  await page.getByRole('menuitem', { name: 'Export voice' }).click()
  const voice = await voiceDownload
  expect(voice.suggestedFilename()).toBe('60-S ORGAN.syx')
  const voiceBytes = await bytes(voice)
  expect(voiceBytes).toHaveLength(163)
  expect([...voiceBytes.subarray(0, 6)]).toEqual([0xf0, 0x43, 0x00, 0x00, 0x01, 0x1b])

  const bankDownload = page.waitForEvent('download')
  await menu.click()
  await page.getByRole('menuitem', { name: 'Export bank' }).click()
  const bank = await bankDownload
  expect(bank.suggestedFilename()).toBe('AMY 01.syx')
  const bankBytes = await bytes(bank)
  expect(bankBytes).toHaveLength(4104)
  expect([...bankBytes.subarray(0, 6)]).toEqual([0xf0, 0x43, 0x00, 0x09, 0x20, 0x00])
  expect(bankBytes).toEqual(new Uint8Array(await readFile('public/patch-library/amy/amy-01.syx')))
})

test('copies a voice to My patches, which keeps it through a reload', async ({ page }) => {
  await page.goto('/patches?emulator=0')
  await page.getByRole('tab', { name: 'DX7 libraries' }).click()
  const libraries = page.getByRole('tabpanel', { name: 'DX7 libraries' })
  await libraries.getByRole('searchbox', { name: 'Search voices' }).fill('60-s organ')
  await libraries.getByRole('button', { name: 'Actions for 60-S ORGAN' }).click()
  await page.getByRole('menuitem', { name: 'Copy to My patches' }).click()
  await expect(page.getByText('Copied 60-S ORGAN to My patches')).toBeVisible()

  await page.reload()
  await page.getByRole('tab', { name: /^My patches/ }).click()
  await openDetails(page, '60-S ORGAN')
  await expect(page.getByRole('region', { name: 'Settings of 60-S ORGAN' })).toBeVisible()
})
