/**
 * The printable kit sheet (docs/plan/unblocked-work.md §10): on screen it stays out of the way;
 * in print it is all that shows, with each kit key and every user patch.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

test('prints the kit keys and user patches, and nothing else', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Pads' }).click()

  // The button opens the browser's print dialog, which the test stands in for.
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printed', '')
  })
  await page.getByRole('button', { name: 'Print kit sheet' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-printed', '')

  const sheet = page.getByRole('region', { name: /: kit sheet$/ })
  await expect(sheet).toBeHidden()

  await page.emulateMedia({ media: 'print' })
  await expect(sheet).toBeVisible()
  await expect(page.getByRole('main')).toBeHidden()
  await expect(page.getByRole('banner').first()).toBeHidden()

  const keys = sheet.getByRole('table', { name: 'Kit keys' })
  await expect(keys.getByRole('row')).toHaveCount(14)
  await expect(keys.getByRole('row', { name: /^C4 / })).toContainText('KICK.wav')
  await expect(keys.getByRole('row', { name: /^F4 / })).toContainText('-5 st -12 ct')
  await expect(keys.getByRole('row', { name: /^G4 / })).toContainText('Empty')
  const patches = sheet.getByRole('table', { name: 'User patches' })
  await expect(patches.getByRole('row')).toHaveCount(10)
  await expect(patches.getByRole('row', { name: /^264 / })).toContainText('None')

  await page.emulateMedia({ media: 'screen' })
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('main')).toBeVisible()
})
