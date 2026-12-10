/** User patches 258–359 on the Patches screen open the sample editor (phase 1 of patch editing). */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

test('lists user patches after the factory ones and edits one in place', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Patches' }).click()
  const user = page.getByRole('tab', { name: 'User 9' })
  await user.click()
  const panel = page.getByRole('tabpanel', { name: 'User 9' })
  await expect(panel.getByRole('rowheader')).toHaveCount(9)

  const kick = panel.getByRole('button', { name: 'KICK.wav: edit user patch 258' })
  await kick.click()
  await expect(kick).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('tab', { name: 'Trim and tune' })).toBeVisible()
  await expect(panel.getByRole('tab', { name: 'Edit audio' })).toBeVisible()
})

test('tags factory patches with the tag picker, suggests the tags in use and finds them', async ({
  page,
}) => {
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Patches' }).click()

  const tagPatch = async (patch: string, typed: string) => {
    await page.getByRole('button', { name: `Actions for ${patch}` }).click()
    await page.getByRole('menuitem', { name: 'Tags…' }).click()
    const dialog = page.getByRole('dialog', { name: `Tags for ${patch}` })
    const field = dialog.getByRole('textbox', { name: 'New tag' })
    await expect(field).toBeFocused()
    await field.fill(typed)
    await field.press('Enter')
    return dialog
  }

  const first = await tagPatch('Juno A11 Brass Set 1', 'horns, intro')
  await expect(first.getByRole('checkbox', { name: 'intro' })).toBeChecked()
  await first.getByRole('button', { name: 'Close' }).click()
  await expect(first).toBeHidden()

  // The next patch's picker suggests both tags, unticked, and ticks one on.
  const second = await tagPatch('Juno A12 Brass Swell', '')
  const horns = second.getByRole('checkbox', { name: 'horns' })
  await expect(horns).not.toBeChecked()
  // Ticked once it's saved, so a click rather than check().
  await horns.click()
  await expect(horns).toBeChecked()
  await expect(second.getByRole('status')).toHaveText('Tagged Juno A12 Brass Swell horns.')
  await page.keyboard.press('Escape')
  await expect(second).toBeHidden()

  await page.getByRole('searchbox', { name: 'Search patches' }).fill('horns intro')
  await expect(page.getByText('1 patch', { exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search patches' }).fill('')

  // The patch's details have a Tags tab too, like a slot's edit area.
  await page.getByRole('button', { name: 'Juno A12 Brass Swell: settings and tags' }).click()
  const details = page.getByRole('region', { name: 'Details of Juno A12 Brass Swell' })
  await details.getByRole('tab', { name: 'Tags' }).click()
  const field = details.getByRole('combobox', { name: 'New tag' })
  await field.fill('in')
  await details.getByRole('option', { name: /^intro/ }).click()
  await expect(
    details.getByRole('list', { name: 'Tags for Juno A12 Brass Swell' }).getByRole('listitem'),
  ).toHaveText(['horns', 'intro'])
  await page.getByRole('button', { name: 'Take intro off Juno A12 Brass Swell' }).click()
  await page.getByRole('button', { name: 'Take horns off Juno A12 Brass Swell' }).click()
  await expect(page.getByRole('list', { name: 'Tags for Juno A12 Brass Swell' })).toHaveCount(0)
})

test('loads a picked patch on the MD-7 and sets its sound from the keyboard', async ({ page }) => {
  await page.goto('/patches?emulator=1')
  const panel = page.getByRole('region', { name: 'On your MD-7' })
  await page.getByRole('button', { name: 'DX7 BRASS 1: settings and tags' }).click()
  await expect(panel.getByRole('status')).toHaveText('Sent DX7 BRASS 1 to the MD-7.')

  await panel.getByText('Sound controls').press('Enter')
  const cutoff = panel.getByRole('slider', { name: 'Cutoff' })
  await expect(cutoff).toHaveAttribute('aria-valuetext', 'Not set')
  await cutoff.press('ArrowLeft')
  await expect(cutoff).toHaveAttribute('aria-valuetext', '126')
})
