/**
 * Tagging phase 1 (docs/plan/tagging.md §4, tagging-comparison.md §4): a folder comes in tagged by
 * its folders; the Library's tag chips require two tags from the keyboard and exclude a third with
 * its − button, with counts that follow the filters; More tags… adds a tag beyond the 12 shown; a
 * sample's tag chip takes a tag off it; and the tag manager merges two spellings of one tag.
 */
import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'
import { closeImport, openImport } from './support/samples.ts'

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

test('filters the Library by tags, adds one from More tags, untags a sample and merges two spellings', async ({
  page,
}, testInfo) => {
  const drums = await writeDrums(testInfo.outputPath('upload'))
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await page.getByLabel('Choose a folder').setInputFiles(drums)
  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(5)
  // One more sample with eight tags of its own, so there are more tags than chips.
  await page
    .getByRole('textbox', { name: 'Tag every file in this import' })
    .fill('bright, cymbal, live, long, metal, open, ride, wash')
  await page.getByLabel('Choose files').setInputFiles({
    name: 'Ride.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(md7Wav(4804)),
  })
  await expect(tray.getByText('Ready as-is')).toHaveCount(6)
  await closeImport(page)

  await page.getByRole('tab', { name: /^Library/ }).click()
  const list = page.getByRole('group', { name: 'Samples' })
  const chips = page.getByRole('group', { name: 'Filter by tag' })
  const chip = (name: string | RegExp) => chips.getByRole('button', { name })

  // The 12 most used tags, most used first; the 13th is under More tags….
  await expect(chips.getByRole('button', { name: /, \d+ samples?, / })).toHaveCount(12)
  await expect(chip(/^wash,/)).toHaveCount(0)

  // The chips are one tab stop: require Drums and 808 from the keyboard.
  await chip('Drums, 5 samples, not filtering').focus()
  await page.keyboard.press('Enter')
  await expect(chip('Drums, 5 samples, required')).toBeFocused()
  await expect(list.getByRole('radio')).toHaveCount(5)
  await page.keyboard.press('ArrowRight')
  await expect(chip(/^808,/)).toBeFocused()
  await page.keyboard.press('Space')
  await expect(chip('808, 3 samples, required')).toBeVisible()
  await expect(list.getByRole('radio')).toHaveCount(3)
  // Counts follow the other filters: no 808 sample is also tagged TR-808, so it dims to none.
  await expect(chip('TR-808, 0 samples, not filtering')).toBeVisible()
  await expect(chip('Loops, 1 sample, not filtering')).toBeVisible()

  // Exclude Loops with its own − button.
  await chips.getByRole('button', { name: 'Exclude Loops' }).click()
  await expect(chip('Loops, 1 sample, excluded')).toBeVisible()
  await expect(chips.getByRole('button', { name: 'Exclude Loops' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(list.getByRole('radio')).toHaveCount(2)
  await expect(list.getByRole('radio', { name: /^Kick/ })).toBeVisible()
  await expect(list.getByRole('radio', { name: /^Snare/ })).toBeVisible()
  await expect(chip('808, 2 samples, required')).toBeVisible()

  // The manager offers the two spellings as a merge, and merges only when asked.
  await page.getByRole('button', { name: 'Library actions' }).click()
  await page.getByRole('menuitem', { name: 'Manage tags…' }).click()
  const manager = page.getByRole('dialog', { name: 'Tags' })
  const dupes = manager.getByRole('region', { name: 'Likely duplicates' })
  await expect(dupes.getByRole('listitem')).toHaveText(/TR-808 \(1\), tr808 \(1\)/)
  await dupes.getByRole('button', { name: 'Merge tr808 into TR-808' }).click()
  await expect(manager.getByRole('status')).toHaveText('Merged tr808 into TR-808 on 1 sample.')
  await expect(dupes).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(manager).toBeHidden()
  await expect(chip(/^tr808,/)).toHaveCount(0)

  // With the merge there are 12 tags, so wash now has a chip; More tags… is gone.
  await page.getByRole('button', { name: 'Clear tag filters' }).click()
  await expect(chip('wash, 1 sample, not filtering')).toBeVisible()
  await expect(chips.getByRole('button', { name: 'More tags…' })).toHaveCount(0)

  // A thirteenth tag on one sample: More tags… lists it and adds it as a chip.
  await page.getByRole('searchbox', { name: 'Search samples' }).fill('Rim')
  await expect(list.getByRole('radio')).toHaveCount(1)
  await list.getByRole('radio', { name: /^Rim/ }).check()
  // The chosen sample's Tag button, beside its name.
  await page.getByRole('region', { name: 'Rim' }).getByRole('button', { name: 'Tag Rim' }).click()
  await page.getByRole('textbox', { name: 'New tag' }).fill('zzz rim')
  await page.getByRole('textbox', { name: 'New tag' }).press('Enter')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Take zzz rim off Rim' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search samples' }).fill('')
  await chips.getByRole('button', { name: 'More tags…' }).click()
  const more = page.getByRole('dialog', { name: '1 more tag' })
  await expect(more.getByRole('searchbox', { name: 'Filter tags' })).toBeFocused()
  await more.getByRole('searchbox', { name: 'Filter tags' }).fill('zzz')
  await more.getByRole('button', { name: 'zzz rim, 1 sample' }).click()
  await expect(more).toBeHidden()
  await expect(chip('zzz rim, 1 sample, required')).toBeVisible()
  await expect(list.getByRole('radio')).toHaveCount(1)

  // Take a tag off one sample from its tag chips.
  await page.getByRole('button', { name: 'Clear tag filters' }).click()
  await list.getByRole('radio', { name: /^Ride/ }).check()
  const rideTags = page.getByRole('list', { name: 'Tags for Ride' })
  await rideTags.getByRole('button', { name: 'Take metal off Ride' }).click()
  await expect(rideTags.getByRole('button', { name: 'Take metal off Ride' })).toHaveCount(0)
  await expect(rideTags.getByRole('button', { name: 'Take open off Ride' })).toBeFocused()
  await expect(chip(/^metal,/)).toHaveCount(0)
})
