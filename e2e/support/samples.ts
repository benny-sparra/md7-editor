/** Steps on the Samples screen the journeys share. */
import { expect, type Page } from '@playwright/test'

const importDialog = (page: Page) => page.getByRole('dialog', { name: 'Import samples' })

/** Opens the Import dialog, unless it's open already. */
export async function openImport(page: Page): Promise<void> {
  if (await importDialog(page).isVisible()) return
  await page.getByRole('button', { name: 'Import…' }).click()
  await expect(importDialog(page)).toBeVisible()
}

/** Closes the Import dialog, back to the screen behind it. */
export async function closeImport(page: Page): Promise<void> {
  await importDialog(page).getByRole('button', { name: 'Close' }).click()
  await expect(importDialog(page)).toBeHidden()
}

/** Waits for slides and fades to finish, so what's measured or dragged stays put. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getComputedTiming().iterations === Infinity,
      ),
  )
}

/** The list's tile for a slot of the active set. */
export const slotTile = (page: Page, slot: number) =>
  page.getByRole('group', { name: 'Samples' }).getByRole('radio', {
    name: new RegExp(`, slot ${slot}$`),
  })
