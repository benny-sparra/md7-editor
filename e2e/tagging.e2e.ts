/**
 * Tagging phase 1 (docs/plan/tagging.md §4): a folder comes in tagged by its folders, the Library's
 * tag chips require two tags and exclude a third from the keyboard, and the tag manager merges two
 * spellings of one tag that it offers as likely duplicates.
 */
import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

/** A folder called Drums, with two spellings of one drum machine, written to this test's output. */
async function writeDrums(root: string) {
  const files: [string, number][] = [
    ['808/Kick.wav', 4800],
    ['808/Snare.wav', 4801],
    ['808/Loops/Break.wav', 9600],
    ['TR-808/Clap.wav', 4802],
    ['tr808/Rim.wav', 4803],
  ]
  const drums = join(root, 'Drums')
  for (const [path, frames] of files) {
    await mkdir(dirname(join(drums, path)), { recursive: true })
    await writeFile(join(drums, path), md7Wav(frames))
  }
  return drums
}

test('filters the Library by two tags, excludes one, and merges two spellings of a tag', async ({
  page,
}, testInfo) => {
  const drums = await writeDrums(testInfo.outputPath('upload'))
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: 'Import' }).click()
  await page.getByLabel('Choose a folder').setInputFiles(drums)
  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(5)

  await page.getByRole('tab', { name: /^Library/ }).click()
  const list = page.getByRole('group', { name: 'Library samples' })
  const chips = page.getByRole('group', { name: 'Filter by tag' })
  const chip = (name: string | RegExp) => chips.getByRole('button', { name })

  // The chips are one tab stop: require 808 and Drums, then exclude Loops, from the keyboard.
  await chip(/^808,/).focus()
  await page.keyboard.press('Enter')
  await expect(chip('808, 3 samples, required')).toBeFocused()
  await expect(list.getByRole('radio')).toHaveCount(3)
  await page.keyboard.press('ArrowRight')
  await expect(chip(/^Drums,/)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(chip('Drums, 5 samples, required')).toBeVisible()
  await expect(list.getByRole('radio')).toHaveCount(3)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(chip('Loops, 1 sample, excluded')).toBeFocused()
  await expect(list.getByRole('radio')).toHaveCount(2)
  await expect(list.getByRole('radio', { name: /^Kick/ })).toBeVisible()
  await expect(list.getByRole('radio', { name: /^Snare/ })).toBeVisible()

  // The manager offers the two spellings as a merge, and merges only when asked.
  await page.getByRole('button', { name: 'Manage tags…' }).click()
  const manager = page.getByRole('dialog', { name: 'Tags' })
  const dupes = manager.getByRole('region', { name: 'Likely duplicates' })
  await expect(dupes.getByRole('listitem')).toHaveText(/TR-808 \(1\), tr808 \(1\)/)
  await dupes.getByRole('button', { name: 'Merge tr808 into TR-808' }).click()
  await expect(manager.getByRole('status')).toHaveText('Merged tr808 into TR-808 on 1 sample.')
  await expect(dupes).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(manager).toBeHidden()

  await expect(chip(/^tr808,/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Clear tag filters' }).click()
  await chip('TR-808, 2 samples, not filtering').click()
  await expect(list.getByRole('radio')).toHaveCount(2)
  await expect(list.getByRole('radio', { name: /^Clap/ })).toBeVisible()
  await expect(list.getByRole('radio', { name: /^Rim/ })).toBeVisible()
})
