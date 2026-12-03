/**
 * Sets journeys (docs/plan/sets-build.md §6) with the real File System Access code running against
 * a seeded card in OPFS and the IndexedDB Set store (`?emulator=0`).
 */
import { expect, test, type Page } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { applyToCard, openCardAsSet } from './support/sets.ts'

/** Imports a WAV into the Library and puts it in the active Set's first free slot. */
async function addSample(page: Page, name: string, frames: number) {
  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: 'Import' }).click()
  await page.getByLabel('Choose files').setInputFiles({
    name: `${name}.wav`,
    mimeType: 'audio/wav',
    buffer: Buffer.from(md7Wav(frames)),
  })
  await page.getByRole('tab', { name: /^Library/ }).click()
  await expect(
    page
      .getByRole('group', { name: 'Library samples' })
      .getByRole('radio', { name: new RegExp(`^${name}`) }),
  ).toBeChecked()
  await page.getByRole('button', { name: 'Add to slot' }).click()
}

test('creates a set, adds a sample, applies it to a card and finds it up to date on reopening', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/sets?emulator=0')
  await expect(page.getByText(/^No sets yet\. Make a new one/)).toBeVisible()

  await page.getByRole('button', { name: 'New set' }).click()
  const naming = page.getByRole('dialog', { name: 'New set' })
  await naming.getByRole('textbox', { name: 'Name' }).fill('Snares')
  await naming.getByRole('textbox', { name: 'Name' }).press('Enter')
  await expect(page.getByRole('radio', { name: 'Snares' })).toBeChecked()
  await expect(page.getByRole('button', { name: 'Set: Snares' })).toBeVisible()

  await addSample(page, 'Snare Hit', 4800)
  await page.getByRole('tab', { name: 'Slots' }).click()
  await expect(page.getByRole('button', { name: 'Slot 258 actions' })).toBeVisible()

  // The card holds another Set's samples, so importing it is offered first; this applies instead.
  await page.getByRole('link', { name: 'Home' }).click()
  await page.getByRole('button', { name: 'Open card' }).click()
  await expect(page.getByText('This card doesn’t hold any of your sets.')).toBeVisible()
  await expect(page.getByText(/^1 file to write, /)).toBeVisible()
  await applyToCard(page, { removeUnused: true })

  const manifest = JSON.parse((await readCardFile(page, 'typical', 'load_info.json')) ?? '{}') as {
    slots: { slot: number; file: string }[]
  }
  expect(manifest.slots).toEqual([expect.objectContaining({ slot: 258 })])
  expect(await readCardFile(page, 'typical', manifest.slots[0]!.file)).not.toBeNull()
  // Files the old manifest used went with "Remove files no longer used".
  expect(await readCardFile(page, 'typical', 'kits/808/KICK.wav')).toBeNull()

  // Reopening the card finds the Set it holds.
  await page.getByRole('button', { name: 'Card actions' }).click()
  await page.getByRole('menuitem', { name: 'Close card' }).click()
  await page.getByRole('button', { name: 'Open card' }).click()
  await expect(page.getByText('Up to date: the card holds this set.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Import as new set' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Set: Snares' })).toBeVisible()
})

test('imports a card as a set, listed on the sets screen and kept after a reload', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/sets?emulator=0')
  await openCardAsSet(page)
  await expect(page.getByRole('button', { name: 'Set: typical' })).toBeVisible()

  await page.getByRole('link', { name: 'Home' }).click()
  const table = page.getByRole('table', { name: 'Your sets' })
  await expect(table.getByRole('radio', { name: 'typical' })).toBeChecked()
  await expect(table.getByRole('row', { name: /^typical/ })).toContainText('9 samples')
  await expect(table.getByRole('row', { name: /^typical/ })).toContainText('Just now')

  // The Set lives in IndexedDB, so it outlasts the page.
  await page.reload()
  await expect(
    page.getByRole('table', { name: 'Your sets' }).getByRole('radio', { name: 'typical' }),
  ).toBeChecked()
})

test('switches sets from the header and sees the transfer size change', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/sets?emulator=0')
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

  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByText(/^1 file to write, 94 KB$/)).toBeVisible()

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
  await expect(page.getByText('Up to date: the card holds this set.')).toBeVisible()

  await page.getByRole('button', { name: 'Set: typical' }).click()
  await page.getByRole('option', { name: /^typical copy/ }).click()
  await expect(page.getByText(/^1 file to write, 94 KB$/)).toBeVisible()
})
