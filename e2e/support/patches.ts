import type { Page } from '@playwright/test'

/** Picks a patch from the Synth screen's list, then opens its editor. */
export async function openDetails(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: 'Edit sound' }).click()
}

/** Goes back from a synth patch's editor to the list. */
export async function backToPatches(page: Page) {
  await page.getByRole('button', { name: 'Patches', exact: true }).click()
  await page.getByRole('tablist', { name: 'Patch banks' }).waitFor()
}
