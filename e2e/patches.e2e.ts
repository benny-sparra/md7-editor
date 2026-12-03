/** User patches 258–359 on the Patches screen open the sample editor (phase 1 of patch editing). */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'

test('lists user patches after the factory ones and edits one in place', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/card?emulator=0')
  await page.getByRole('button', { name: 'Open card' }).click()
  await expect(page.getByText(/No problems found/)).toBeVisible()

  await page.getByRole('link', { name: 'Patches' }).click()
  const user = page.getByRole('tab', { name: 'User9' })
  await user.click()
  const panel = page.getByRole('tabpanel', { name: 'User9' })
  await expect(panel.getByRole('rowheader')).toHaveCount(9)

  const kick = panel.getByRole('button', { name: 'KICK.wav: edit user patch 258' })
  await kick.click()
  await expect(kick).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('tab', { name: 'Trim and tune' })).toBeVisible()
  await expect(panel.getByRole('tab', { name: 'Edit audio' })).toBeVisible()
})
