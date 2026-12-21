/**
 * Tagging phase 2 (docs/plan/tagging.md §5–7): a folder of drums comes in with the roles its names
 * and folders suggest; the Library filters by role and sets one by hand; the Kit screen
 * swaps a key for another snare.
 */
import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'
import { closeImport, openImport } from './support/samples.ts'

/** A folder called Drums, written to this test's output. */
async function writeDrums(root: string) {
  const files: [string, number][] = [
    ['Kick 1.wav', 4800],
    ['Snare 1.wav', 4801],
    ['Snare 2.wav', 4802],
    ['CHH.wav', 4803],
    ['Snares/014.wav', 4804],
    ['thing.wav', 4805],
  ]
  const drums = join(root, 'Drums')
  for (const [path, frames] of files) {
    await mkdir(dirname(join(drums, path)), { recursive: true })
    await writeFile(join(drums, path), md7Wav(frames))
  }
  return drums
}

test('imports drums with suggested roles and swaps a key for another of its role', async ({
  page,
}, testInfo) => {
  const drums = await writeDrums(testInfo.outputPath('upload'))
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await expect(
    page.getByRole('checkbox', {
      name: 'Give each file the role its name suggests, such as kick or snare',
    }),
  ).toBeChecked()
  await page.getByLabel('Choose a folder').setInputFiles(drums)
  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(6)
  await expect(tray.getByText('Role: Snare')).toHaveCount(3)
  await expect(tray.getByText('Role: Kick')).toHaveCount(1)
  await expect(tray.getByText('Role: Closed hat')).toHaveCount(1)
  await closeImport(page)

  // The Library filters by role, and a sample with no role gets one by hand.
  await page.getByRole('tab', { name: /^Library/ }).click()
  const list = page.getByRole('group', { name: 'Samples' })
  const roleFilter = page.getByRole('combobox', { name: 'Filter by role' })
  await roleFilter.selectOption({ label: 'Snare (3)' })
  await expect(list.getByRole('radio')).toHaveCount(3)
  await roleFilter.selectOption({ label: 'Any role' })
  await list.getByText('thing', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Role of thing' }).selectOption({ label: 'Tom' })
  await expect(list.getByText(/^Tom · /)).toBeVisible()

  // Put a snare on a key, then swap it for another from the Library.
  await list.getByText('Snare 1', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Slot for Snare 1' }).waitFor()
  await page.getByRole('button', { name: 'Add to slot' }).click()
  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: 'G4: Empty' }).click()
  await page.getByRole('button', { name: /^Put slot \d+, Snare 1\.wav, on G4/ }).click()
  await page.getByRole('button', { name: 'Key G4 actions' }).click()
  await page.getByRole('menuitem', { name: 'Swap for another snare' }).click()
  await expect(page.getByText(/^Put (Snare 2|014) on G4\.$/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^G4: (Snare 2|014)\.wav$/ })).toBeVisible()
})
