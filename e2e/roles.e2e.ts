/**
 * Tagging phase 2 (docs/plan/tagging.md §5–7): a folder of drums comes in with the roles its names
 * and folders suggest; the Library filters by role and sets one by hand; the Kit screen fills the
 * keys from the folder's tag with the General MIDI layout, then swaps one key for another snare.
 */
import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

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

test('imports drums with suggested roles, fills the kit from their tag and swaps a key', async ({
  page,
}, testInfo) => {
  const drums = await writeDrums(testInfo.outputPath('upload'))
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: 'Import' }).click()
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

  // The Library filters by role, and a sample with no role gets one by hand.
  await page.getByRole('tab', { name: /^Library/ }).click()
  const list = page.getByRole('group', { name: 'Library samples' })
  const roleFilter = page.getByRole('combobox', { name: 'Filter by role' })
  await roleFilter.selectOption({ label: 'Snare (3)' })
  await expect(list.getByRole('radio')).toHaveCount(3)
  await roleFilter.selectOption({ label: 'Any role' })
  await list.getByText('thing', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Role of thing' }).selectOption({ label: 'Tom' })
  await expect(list.getByText(/^Tom · /)).toBeVisible()

  // Fill the kit from the Drums tag with the General MIDI layout.
  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: 'Fill from tags…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Fill the kit from tags' })
  await dialog.getByRole('button', { name: /^Drums, 6 samples, not filtering/ }).click()
  const plan = dialog.getByRole('list')
  await expect(plan.getByRole('listitem').first()).toHaveText('C4KickKick 1')
  // Natural order puts 014 before Snare 1.
  await expect(plan.getByRole('listitem').nth(2)).toHaveText('D4Snare014')
  await dialog.getByRole('button', { name: 'Fill the kit' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/^Filled 5 keys from Drums\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'C4: Kick 1.wav' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'D4: 014.wav' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'E4: Snare 1.wav' })).toBeVisible()

  // Swap D4 for another snare from the same source: the closest-sounding first (phase 2b,
  // tagging.md §13), which for these generated files is Snare 2.
  await page.getByRole('button', { name: 'D4: 014.wav' }).click()
  await page.getByRole('button', { name: 'Key D4 actions' }).click()
  await page.getByRole('menuitem', { name: 'Swap for another snare' }).click()
  await expect(page.getByText('Put Snare 2 on D4.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'D4: Snare 2.wav' })).toBeVisible()
})
