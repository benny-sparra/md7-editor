/** User patches 258–359 on the Patches screen open the sample editor (phase 1 of patch editing). */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { openDetails } from './support/patches.ts'
import { openCardAsSet } from './support/sets.ts'

test('lists user patches after the factory ones and edits one under its name', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Synth' }).click()
  const user = page.getByRole('tab', { name: 'User 9' })
  await user.click()
  const panel = page.getByRole('tabpanel', { name: 'User 9' })
  await expect(panel.getByRole('list', { name: 'Patches' }).locator('> li')).toHaveCount(9)

  await panel.getByRole('button', { name: 'KICK.wav', exact: true }).click()
  const shown = page.getByRole('region', { name: 'KICK.wav' })
  await shown.getByRole('button', { name: 'Edit sample' }).click()
  await expect(shown.getByRole('tab', { name: 'Trim and tune' })).toBeVisible()
  await expect(shown.getByRole('tab', { name: 'Edit audio' })).toBeVisible()
  // It slides shut, and is gone once it has.
  const edit = shown.getByRole('button', { name: 'Edit sample' })
  await expect(edit).toHaveAttribute('aria-expanded', 'true')
  await edit.click()
  await expect(edit).toHaveAttribute('aria-expanded', 'false')
  await expect(shown.locator('[role="tab"]')).toHaveCount(0)
  await expect(edit).toBeFocused()
})

test('steps through the patches from the box, then from the editor', async ({ page }) => {
  await page.goto('/?emulator=1')
  await page.getByRole('link', { name: 'Synth' }).click()
  const box = (name: string) => page.getByRole('region', { name, exact: true })
  await expect(box('Juno A11 Brass Set 1')).toBeVisible()
  // The patch changes on a connected MD-7 too, once the keyboard plays there.
  await page.getByRole('button', { name: 'Keyboard', exact: true }).click()
  await page.getByRole('radio', { name: 'Browser' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'MD-7' })).toBeChecked()

  // Side by side, the columns read down one and then the next.
  const row = async (index: number) =>
    (await page.getByRole('list', { name: 'Patches' }).locator('> li').nth(index).boundingBox())!
  const [first, second] = [await row(0), await row(1)]
  expect(second.x).toBe(first.x)
  expect(second.y).toBeGreaterThan(first.y)

  const next = page.getByRole('button', { name: 'Next patch' })
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(box('Juno A12 Brass Swell')).toBeVisible()
  await expect(next).toBeFocused()

  await page.getByRole('button', { name: 'Edit sound' }).click()
  await next.click()
  await expect(page.getByRole('region', { name: 'Settings of Juno A13 Trumpet' })).toBeVisible()
  await expect(
    page.getByRole('list', { name: 'Patches' }).locator('[aria-current="true"]'),
  ).toHaveText(/Juno A13 Trumpet/)
})

test('tags factory patches with the tag picker, suggests the tags in use and finds them', async ({
  page,
}) => {
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Synth' }).click()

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
  await openDetails(page, 'Juno A12 Brass Swell')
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
