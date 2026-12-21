/**
 * Sets journeys (docs/plan/sets-build.md §6) with the real File System Access code running against
 * a seeded card in OPFS and the IndexedDB Set store (`?emulator=0`).
 */
import { expect, test, type Page } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { applyToCard, expectToWrite, expectUpToDate, openCardAsSet } from './support/sets.ts'
import { closeImport, openImport, slotTile } from './support/samples.ts'

/** Imports a WAV into the Library and puts it in the active Set's first free slot. */
async function addSample(page: Page, name: string, frames: number) {
  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await page.getByLabel('Choose files').setInputFiles({
    name: `${name}.wav`,
    mimeType: 'audio/wav',
    buffer: Buffer.from(md7Wav(frames)),
  })
  await expect(
    page
      .getByRole('list', { name: 'Import queue' })
      .getByRole('listitem')
      .filter({ hasText: `${name}.wav` })
      .getByText(/^(Ready as-is|Already in Library)$/),
  ).toBeVisible()
  await closeImport(page)
  // The list shows what came in, with the newest chosen.
  await expect(page.getByRole('tab', { name: /^Just imported/ })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(
    page
      .getByRole('group', { name: 'Samples' })
      .getByRole('radio', { name: new RegExp(`^${name}`) }),
  ).toBeChecked()
  await page.getByRole('button', { name: 'Add to slot' }).click()
}

test('creates a set, adds a sample, applies it to a card and finds it up to date', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await expect(page.getByRole('radio', { name: 'My first set' })).toBeChecked()

  await page.getByRole('button', { name: 'New set', exact: true }).click()
  const naming = page.getByRole('dialog', { name: 'New set' })
  await naming.getByRole('textbox', { name: 'Name' }).fill('Snares')
  await naming.getByRole('textbox', { name: 'Name' }).press('Enter')
  await expect(page.getByRole('radio', { name: 'Snares' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Set: Snares' })).toBeVisible()

  await addSample(page, 'Snare Hit', 4800)
  await page.getByRole('tab', { name: /^In this set/ }).click()
  await expect(slotTile(page, 258)).toBeAttached()

  // No card is open yet, so applying asks for it first.
  await applyToCard(page, { removeUnused: true })

  const manifest = JSON.parse((await readCardFile(page, 'typical', 'load_info.json')) ?? '{}') as {
    slots: { slot: number; file: string }[]
  }
  expect(manifest.slots).toEqual([expect.objectContaining({ slot: 258 })])
  expect(await readCardFile(page, 'typical', manifest.slots[0]!.file)).not.toBeNull()
  // Files the old manifest used went with "Remove files no longer used".
  expect(await readCardFile(page, 'typical', 'kits/808/KICK.wav')).toBeNull()

  // Comparing again reads the card afresh, and finds it holds the set.
  await expectUpToDate(page)
  await expect(page.getByRole('button', { name: 'Set: Snares' })).toBeVisible()
})

test('imports a card as a set, listed on the sets screen and kept after a reload', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await expect(page.getByRole('button', { name: 'Set: typical' })).toBeVisible()

  await page.getByRole('link', { name: 'Home' }).click()
  const list = page.getByRole('list', { name: 'Your sets' })
  const item = list.getByRole('listitem').filter({ hasText: 'typical' })
  await expect(item.getByRole('radio', { name: 'typical' })).toBeChecked()
  await expect(item).toContainText('9 samples')
  await expect(item).toContainText('Just now')

  // The Set lives in IndexedDB, so it outlasts the page.
  await page.reload()
  await expect(
    page.getByRole('list', { name: 'Your sets' }).getByRole('radio', { name: 'typical' }),
  ).toBeChecked()
})

test('switches sets from the header and sees the transfer size change', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  // A copy of the card's Set with one more sample.
  await page.getByRole('link', { name: 'Home' }).click()
  await page.getByRole('button', { name: 'Actions for typical' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await page
    .getByRole('dialog', { name: 'Duplicate typical' })
    .getByRole('button', { name: 'Save' })
    .click()
  await expect(page.getByRole('button', { name: 'Set: typical copy' })).toBeVisible()
  await addSample(page, 'Clap', 48_000)

  await expectToWrite(page, 'Clap.wav', '94 KB')

  // The header's switcher, from the keyboard.
  const switcher = page.getByRole('button', { name: 'Set: typical copy' })
  await switcher.click()
  const list = page.getByRole('listbox', { name: 'Sets' })
  await expect(list.getByRole('option', { name: /^typical copy/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  // Newest first: the copy, then the card's own Set.
  await expect(list.getByRole('option').nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(list).toBeHidden()
  await expect(page.getByRole('button', { name: 'Set: typical' })).toBeFocused()
  await expectUpToDate(page)

  // Pressing the button a second time closes the list, rather than reopening it.
  const trigger = page.getByRole('button', { name: 'Set: typical' })
  await trigger.click()
  await expect(list).toBeVisible()
  await trigger.click()
  await expect(list).toBeHidden()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toBeFocused()

  await trigger.click()
  await page.getByRole('option', { name: /^typical copy/ }).click()
  await expectToWrite(page, 'Clap.wav', '94 KB')
})
