import type { Page } from '@playwright/test'

/** Picks a patch from the Synth screen's list, then slides out its editor. */
export async function openDetails(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Edit sound' }).click()
}
