/**
 * Batch import (docs/plan/batch-import.md): a folder of kits comes in tagged by its folders, a file
 * already in the Library says so, the batch lands in free slots with names the device tells apart,
 * and the Library tags and removes several samples at once from the keyboard.
 */
import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'
import { closeImport, openImport } from './support/samples.ts'

/** A folder called Pack holding two kits, written where this test keeps its output. */
async function writePack(root: string) {
  const files: [string, number][] = [
    ['808/Funky Groove Kick 01.wav', 4800],
    ['808/Funky Groove Kick 02.wav', 4801],
    ['808/Funky Groove Kick 03.wav', 4802],
    ['909/Kick.wav', 4803],
    ['909/Hat.wav', 2400],
  ]
  const pack = join(root, 'Pack')
  for (const [path, frames] of files) {
    await mkdir(dirname(join(pack, path)), { recursive: true })
    await writeFile(join(pack, path), md7Wav(frames))
  }
  return pack
}

test('imports a folder of kits tagged by folder, flags a repeat, and acts on several samples', async ({
  page,
}, testInfo) => {
  const pack = await writePack(testInfo.outputPath('upload'))
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await page.getByRole('textbox', { name: 'Tag every file in this import' }).fill('drums')
  await expect(
    page.getByRole('checkbox', { name: 'Also tag each file with the folders it came from' }),
  ).toBeChecked()
  await page.getByLabel('Choose a folder').setInputFiles(pack)

  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(5)
  await expect(tray.getByText('Tags: drums, Pack, 808')).toHaveCount(3)
  await expect(tray.getByText('Tags: drums, Pack, 909')).toHaveCount(2)

  // The same hat again, picked on its own: kept as it was, and said so.
  await page.getByLabel('Choose files').setInputFiles({
    name: 'Hat copy.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(md7Wav(2400)),
  })
  await expect(tray.getByText('Already in Library')).toBeVisible()
  await expect(tray.getByText(/Already in the Library as Hat/)).toBeVisible()

  // Five samples, though six files: the repeat is the same sample.
  await page.getByRole('button', { name: 'Add 5 to free slots' }).click()
  await expect(page.getByText('Added 5 samples to the set.')).toBeVisible()
  await closeImport(page)
  await page.getByRole('tab', { name: /^In this set/ }).click()
  // Names cut to what the device shows keep the number that tells them apart.
  for (const n of ['01', '02', '03']) {
    await expect(
      page.getByRole('radio', { name: new RegExp(`^Funky Groove ${n}, slot`) }),
    ).toBeAttached()
  }

  await page.getByRole('tab', { name: /^Library/ }).click()
  const chips = page.getByRole('group', { name: 'Filter by tag' })
  await chips.getByRole('button', { name: /^808,/ }).click()
  const list = page.getByRole('group', { name: 'Samples' })
  await expect(list.getByRole('radio')).toHaveCount(3)

  // The tick boxes are one tab stop: tick the first two from the keyboard.
  const first = page.getByRole('checkbox', { name: 'Tick Funky Groove Kick 01' })
  // The toolbar takes the row the count was in, so ticking doesn't move the list.
  const before = (await list.boundingBox())?.y
  await first.focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('toolbar', { name: /^Actions for the 1 ticked/ })).toBeVisible()
  expect((await list.boundingBox())?.y).toBe(before)
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('checkbox', { name: 'Tick Funky Groove Kick 02' })).toBeFocused()
  await page.keyboard.press('Space')
  const toolbar = page.getByRole('toolbar', { name: 'Actions for the 2 ticked samples' })
  await expect(toolbar).toBeVisible()

  // The Tags… popover opens with its New tag field focused, and Escape returns to its button.
  const tagsButton = toolbar.getByRole('button', { name: 'Tags for the 2 ticked samples' })
  await tagsButton.click()
  const newTag = page.getByRole('textbox', { name: 'New tag' })
  await expect(newTag).toBeFocused()
  await newTag.fill('kicks')
  await newTag.press('Enter')
  await expect(page.getByText('Tagged 2 samples kicks.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(newTag).toBeHidden()
  await expect(tagsButton).toBeFocused()
  await page.getByRole('button', { name: 'Clear tag filters' }).click()
  await chips.getByRole('button', { name: /^kicks,/ }).click()
  await expect(list.getByRole('radio')).toHaveCount(2)

  await toolbar.getByRole('button', { name: 'Remove…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Remove 2 samples?' })
  await expect(dialog.getByRole('button', { name: 'Close' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByText('Removed 2 samples.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear tag filters' }).click()
  await chips.getByRole('button', { name: /^808,/ }).click()
  await expect(list.getByRole('radio')).toHaveCount(1)
})
