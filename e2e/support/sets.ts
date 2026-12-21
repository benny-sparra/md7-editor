/** Steps the sets journeys share: importing a card as a set and applying a set to it. */
import { expect, type Locator, type Page } from '@playwright/test'

/** Picks an item from the active set's menu on Home. */
async function activeSetMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('link', { name: 'Home' }).click()
  await page
    .getByRole('listitem')
    .filter({ has: page.getByRole('radio', { checked: true }) })
    .getByRole('button', { name: /^Actions for / })
    .click()
  await page.getByRole('menuitem', { name: item }).click()
}

/** Opens New set's menu on Home, the other ways to make a set, and returns `item` in it. */
export async function newSetMenuItem(page: Page, item: string): Promise<Locator> {
  await page.getByRole('button', { name: 'More set and card actions' }).click()
  return page.getByRole('menu', { name: 'More set and card actions' }).getByRole('menuitem', {
    name: item,
  })
}

/** Imports the seeded card from Home as a new set, which becomes active. */
export async function openCardAsSet(page: Page): Promise<void> {
  await (await newSetMenuItem(page, 'New set from card')).click()
  await page
    .getByRole('dialog', { name: 'New set from card' })
    .getByRole('button', { name: 'Choose card…' })
    .click()
  await expect(page.getByText(/^Imported the card as a new set\./)).toBeVisible()
}

/** Opens the apply dialog for the active set, which compares it with the card first. */
async function openApply(page: Page): Promise<Locator> {
  await activeSetMenu(page, 'Apply to card')
  const dialog = page.getByRole('dialog', { name: /^Apply .+ to / })
  // With no card open yet, it first says how to get the card ready.
  const insert = page.getByRole('dialog', { name: 'Get your SD card ready' })
  await expect(dialog.or(insert)).toBeVisible()
  if (await insert.isVisible()) {
    await insert.getByRole('button', { name: 'Choose card…' }).click()
  }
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

/** Applies the active set to the card through the plan dialog, from any screen. */
export async function applyToCard(page: Page, options: { removeUnused?: boolean } = {}) {
  const dialog = await openApply(page)
  if (options.removeUnused) {
    await dialog.getByRole('checkbox', { name: 'Remove files no longer used' }).check()
  }
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  const next = page.getByRole('dialog', { name: 'Next, on your MD-7' })
  await expect(next.getByText(/^Applied .+ to the card\.$/)).toBeVisible()
  await next.getByRole('button', { name: 'Close' }).click()
}
