/**
 * Importing a Set from a zip (docs/plan/set-zip-import.md): a Set exported from one browser comes
 * back as a new Set with the same samples, and a zip that would leave its root is refused.
 */
import { readFile } from 'node:fs/promises'

import { expect, test, type Page } from '@playwright/test'
import { zipSync } from 'fflate'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { expectUpToDate, openCardAsSet } from './support/sets.ts'

/** Picks `name` and `buffer` through New set's menu, New set from zip, from the keyboard. */
async function importZip(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'More set and card actions' }).focus()
  await page.keyboard.press('Enter')
  // The menu opens on New set from card; New set from zip is the next item. Waiting for the
  // first item's focus keeps the arrow key from arriving before the menu is ready for it.
  await expect(page.getByRole('menuitem', { name: 'New set from card' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'New set from zip' })).toBeFocused()
  await page.keyboard.press('Enter')
  await (await chooser).setFiles({ name, mimeType: 'application/zip', buffer })
}

/** The list item for the set called `name` on Home. */
const setItem = (page: Page, name: string) =>
  page
    .getByRole('list', { name: 'Your sets' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('radio', { name, exact: true }) })

test('exports a set, imports the zip as a new set and finds the card already holds it', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await expect(page.getByRole('radio', { name: 'typical', exact: true })).toBeChecked()

  const download = page.waitForEvent('download')
  await setItem(page, 'typical').getByRole('button', { name: 'Actions for typical' }).click()
  await page.getByRole('menuitem', { name: 'Export (.zip)' }).click()
  const exported = await download
  expect(exported.suggestedFilename()).toBe('typical.zip')
  const zip = await readFile(await exported.path())

  await importZip(page, exported.suggestedFilename(), zip)
  // The name is taken, so the new set is numbered, and it becomes active.
  await expect(
    page.getByRole('status').filter({ hasText: 'Imported typical (2) as a new set.' }),
  ).toBeVisible()
  await expect(page.getByRole('radio', { name: 'typical (2)', exact: true })).toBeChecked()
  const samples = await setItem(page, 'typical')
    .getByText(/^\d+ samples$/)
    .textContent()
  await expect(setItem(page, 'typical (2)').getByText(/^\d+ samples$/)).toHaveText(samples!)
  // Focus went back to the arrow that opened the menu.
  await expect(page.getByRole('button', { name: 'More set and card actions' })).toBeFocused()

  // Same manifest, same files: applying it would write nothing.
  await expectUpToDate(page)
})

test('refuses a zip with a path outside it, saying why', async ({ page }) => {
  await page.goto('/?emulator=0')
  await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()
  const zip = zipSync({
    'load_info.json': new TextEncoder().encode('{}'),
    '../escape.wav': new Uint8Array(4),
  })
  await importZip(page, 'escape.zip', Buffer.from(zip))
  await expect(page.getByRole('alert')).toContainText(
    'Couldn’t import the zip. The zip has a file whose path leads outside it, so it wasn’t opened.',
  )
  await expect(page.getByRole('list', { name: 'Your sets' }).getByRole('radio')).toHaveCount(1)
})
