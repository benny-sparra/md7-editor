/**
 * Tagging phase 2b (docs/plan/tagging.md §5.1): More like this orders the Library by how alike the
 * one-shots sound, and Swap offers the closest-sounding sample of the key's role first.
 */
import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { drum, type DrumVoice } from '../src/test/fixtures/drums.ts'
import { audioWav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

/** A folder called Drums of generated hits, written to this test's output. */
async function writeDrums(root: string) {
  // A second take of a sound is the same voice at another rate: it sounds alike but isn't the
  // same file. None is at 48 kHz, as the card's own drums are.
  const files: [string, DrumVoice, number][] = [
    ['Hat 1.wav', 'closedHat', 32_000],
    ['Hat 2.wav', 'openHat', 32_000],
    ['Hat 3.wav', 'closedHat', 44_100],
    ['Kick A.wav', 'kick', 32_000],
    ['Kick B.wav', 'kick', 44_100],
    ['Snare.wav', 'snare', 32_000],
  ]
  const drums = join(root, 'Drums')
  await mkdir(drums, { recursive: true })
  for (const [name, voice, rate] of files) {
    await writeFile(join(drums, name), audioWav([drum(voice, rate)], rate))
  }
  return drums
}

test('orders the Library by sound and swaps a key for the closest-sounding hat', async ({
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
  await expect(tray.getByRole('listitem')).toHaveCount(6)
  await expect(tray.getByText('Ready as-is')).toHaveCount(6)

  // More like this on Kick A, among the Drums: the other kick comes next, ahead of the hats and
  // the snare.
  await page.getByRole('tab', { name: /^Library/ }).click()
  await page
    .getByRole('group', { name: 'Filter by tag' })
    .getByRole('button', { name: /^Drums,/ })
    .click()
  const list = page.getByRole('group', { name: 'Library samples' })
  await list.getByText('Kick A', { exact: true }).click()
  await page.getByRole('button', { name: 'Kick A actions' }).click()
  await page.getByRole('menuitem', { name: 'More like this' }).click()
  await expect(page.getByText('Sounds like Kick A: 6 one-shots, closest first.')).toBeVisible()
  const ticks = list.getByRole('checkbox')
  await expect(ticks.nth(0)).toHaveAccessibleName('Tick Kick A')
  await expect(ticks.nth(1)).toHaveAccessibleName('Tick Kick B')
  await page.getByRole('button', { name: 'Back to name order' }).click()
  await expect(ticks.nth(0)).toHaveAccessibleName('Tick Hat 1')

  // Fill from the Drums tag: General MIDI puts Hat 1 on F#4. In name order Swap would bring Hat
  // 2, an open hat; by sound it brings Hat 3, another take of the same closed hat.
  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: 'Fill from tags…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Fill the kit from tags' })
  await dialog.getByRole('button', { name: /^Drums, 6 samples, not filtering/ }).click()
  await dialog.getByRole('button', { name: 'Fill the kit' }).click()
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'F♯4: Hat 1.wav' }).click()
  await page.getByRole('button', { name: 'Key F♯4 actions' }).click()
  await page.getByRole('menuitem', { name: 'Swap for another closed hat' }).click()
  await expect(page.getByText('Put Hat 3 on F♯4.')).toBeVisible()
})
