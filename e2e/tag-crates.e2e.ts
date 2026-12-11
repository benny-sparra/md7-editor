/**
 * Tagging phase 3 (docs/plan/tagging.md §8): the Kit screen's crate narrows to one tag or role of
 * the Library samples behind the Set's slots. Tagging two keys' samples from their menus gives the
 * crate a tag to narrow to, and the narrowing combines with the crate rail and the search.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

test('narrows the kit crate to a tag given from the keys’ menus', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Pads' }).click()

  // No sample has a tag or role yet, so there is nothing to narrow to.
  const narrow = page.getByRole('combobox', { name: 'Only slots with' })
  await expect(page.getByText('9 samples.')).toBeVisible()
  await expect(narrow).toHaveCount(0)

  for (const [note, name] of [
    ['C4', 'KICK.wav'],
    ['C♯4', 'SNARE.wav'],
  ]) {
    await page.getByRole('button', { name: `Key ${note} actions` }).click()
    await page.getByRole('menuitem', { name: 'Tags…' }).click()
    const dialog = page.getByRole('dialog', { name: `Tags for ${name}` })
    const field = dialog.getByRole('textbox', { name: 'New tag' })
    await expect(field).toBeFocused()
    await field.fill('Boom')
    await field.press('Enter')
    await expect(dialog.getByText('Tagged 1 sample Boom.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }

  // From the keyboard: the narrowing select follows the crate rail.
  await page.getByRole('tab', { name: /^All/ }).focus()
  await page.keyboard.press('Tab')
  await expect(narrow).toBeFocused()
  await narrow.selectOption({ label: 'Boom (2)' })
  await expect(page.getByText('2 of 9 samples match.')).toBeVisible()
  const crate = page.getByRole('tabpanel', { name: /^All/ })
  await expect(crate.getByRole('button', { name: /^Put slot/ })).toHaveCount(2)
  await page.getByRole('searchbox', { name: 'Search samples' }).fill('snare')
  await expect(crate.getByRole('button', { name: /^Put slot/ })).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Search samples' }).fill('')

  // Both are on keys, so the Unused crate has none with the tag.
  await page.getByRole('tab', { name: /^Unused/ }).click()
  await expect(page.getByText('No slots in this crate match Boom.')).toBeVisible()
  await narrow.selectOption({ label: 'Any tag or role' })
  await expect(page.getByText('2 samples.')).toBeVisible()
})
