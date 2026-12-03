/** Steps the sets journeys share: importing the open card as a set and applying a set to it. */
import { expect, type Locator, type Page } from '@playwright/test'

/** Picks an item from the SD card's menu on Home. */
export async function cardMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'Card actions' }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Opens the seeded card on Home and keeps it as a new set, which becomes active. */
export async function openCardAsSet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Open card' }).click()
  await cardMenu(page, 'Import as new set')
  await expect(page.getByText(/^Imported the card as a new set\./)).toBeVisible()
}

/** Opens the apply dialog for the active set, which compares it with the card first. */
async function openApply(page: Page): Promise<Locator> {
  await page.getByRole('link', { name: 'Home' }).click()
  await cardMenu(page, 'Apply to card')
  const dialog = page.getByRole('dialog', { name: /^Apply .+ to / })
  await expect(dialog).toBeVisible()
  return dialog
}

/** Checks, without writing, that the card already holds the active set. */
export async function expectUpToDate(page: Page): Promise<void> {
  const dialog = await openApply(page)
  await expect(dialog).toContainText('Every file the set uses is already on the card.')
  await expect(dialog).toContainText('The manifest on the card already matches.')
  await dialog.getByRole('button', { name: 'Close' }).click()
}

/** Checks, without writing, that applying the active set would write `path` at `size`. */
export async function expectToWrite(page: Page, path: string, size: string): Promise<void> {
  const dialog = await openApply(page)
  await expect(dialog.getByRole('listitem').filter({ hasText: path })).toContainText(size)
  await dialog.getByRole('button', { name: 'Close' }).click()
}

/** Applies the active set to the open card through the plan dialog, from any screen. */
export async function applyToCard(page: Page, options: { removeUnused?: boolean } = {}) {
  const dialog = await openApply(page)
  if (options.removeUnused) {
    await dialog.getByRole('checkbox', { name: 'Remove files no longer used' }).check()
  }
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(page.getByText(/^Applied .+ to the card\.$/)).toBeVisible()
}
