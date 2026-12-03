/** Steps the Sets journeys share: importing the open card as a Set and applying a Set to it. */
import { expect, type Page } from '@playwright/test'

/** Opens the seeded card from the Card screen and keeps it as a new Set, which becomes active. */
export async function openCardAsSet(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Open card' }).click()
  // With no Set active yet, the Card screen offers only the import.
  await expect(
    page.getByText(/^No Set is active\.|^This card doesn’t hold any of your Sets\./),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Import as new Set' }).click()
  await expect(page.getByText(/^Imported the card as a new Set\./)).toBeVisible()
  await expect(page.getByText('Up to date: the card holds this Set.')).toBeVisible()
}

/** Applies the active Set to the open card through the plan dialog, from any screen. */
export async function applyToCard(page: Page, options: { removeUnused?: boolean } = {}) {
  await page.getByRole('link', { name: 'Card', exact: true }).click()
  await page.getByRole('button', { name: 'Apply to card' }).click()
  const dialog = page.getByRole('dialog', { name: /^Apply .+ to / })
  if (options.removeUnused) {
    await dialog.getByRole('checkbox', { name: 'Remove files no longer used' }).check()
  }
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(page.getByText(/^Applied .+ to the card\.$/)).toBeVisible()
  await expect(page.getByText('Up to date: the card holds this Set.')).toBeVisible()
}
