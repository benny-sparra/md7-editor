/** Edits to the active set outlast the page, however soon after them it goes away. */
import { expect, test, type Page } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

const emptied = (page: Page, pad: string) =>
  page.getByRole('button', { name: `${pad}: Empty`, exact: true })

/** Empties a pad, and returns as soon as the screen shows it: well before it is saved by itself. */
async function clearPad(page: Page, pad: string) {
  await page.getByRole('button', { name: new RegExp(`^${pad}: .+\\.wav$`) }).focus()
  await page.keyboard.press('Delete')
  await expect(emptied(page, pad)).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Pads' }).click()
})

test('keeps an edit when the page is reloaded at once', async ({ page }) => {
  for (const pad of ['C4', 'D4', 'E4']) {
    await clearPad(page, pad)
    await page.reload()
    await expect(emptied(page, pad)).toBeVisible()
  }
  await expect(emptied(page, 'C4')).toBeVisible()
})

test('keeps an edit when the tab is closed at once', async ({ page, context }) => {
  await clearPad(page, 'C4')
  const closed = page.waitForEvent('close')
  // Without this, Playwright closes the page without telling it, as a crash would.
  await page.close({ runBeforeUnload: true })
  await closed
  const next = await context.newPage()
  await next.goto('/kit?emulator=0')
  await expect(emptied(next, 'C4')).toBeVisible()
})
