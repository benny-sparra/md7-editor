/** Steps on the Samples screen the journeys share. */
import { expect, type Page } from '@playwright/test'

/** Slides out the import drawer at the head of the sample list, unless it's out already. */
export async function openImport(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Import', exact: true })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/** The list's tile for a slot of the active set. */
export const slotTile = (page: Page, slot: number) =>
  page.getByRole('group', { name: 'Samples' }).getByRole('radio', {
    name: new RegExp(`, slot ${slot}$`),
  })
