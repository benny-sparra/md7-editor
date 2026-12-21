/**
 * The Import dialog the Pads and Samples screens share: audio dropped on Pads opens it and goes
 * straight into a free slot, and the tray it fills is still there when Samples opens the dialog.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { closeImport, openImport } from './support/samples.ts'
import { openCardAsSet } from './support/sets.ts'

test('imports audio dropped on Pads into a free slot, and finds the same tray on Samples', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Pads' }).click()

  // A file dragged over the Pads screen opens the dialog, and dropping it imports it.
  const bytes = [...md7Wav(4800)]
  const transfer = await page.evaluateHandle((data) => {
    const files = new DataTransfer()
    files.items.add(new File([new Uint8Array(data)], 'Rim.wav', { type: 'audio/wav' }))
    return files
  }, bytes)
  const pads = page.getByRole('toolbar', { name: 'Pads' })
  await pads.dispatchEvent('dragover', { dataTransfer: transfer })
  const dialog = page.getByRole('dialog', { name: 'Import samples' })
  await expect(dialog).toBeVisible()
  await dialog.dispatchEvent('drop', { dataTransfer: transfer })
  const tray = dialog.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toBeVisible()
  // On Pads it takes a free slot by itself.
  await expect(dialog.getByText('Added 1 sample to the set.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: /to (a )?free slots?$/ })).toHaveCount(0)

  // Escape closes it, and the sample is in the list, ready for a pad.
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('button', { name: /^Put slot \d+, Rim(_\d+)?\.wav, on / }),
  ).toBeVisible()

  // Samples opens the same dialog, with the tray as it was.
  await page.getByRole('link', { name: 'Samples' }).click()
  await openImport(page)
  await expect(tray.getByText('Rim.wav')).toBeVisible()
  await closeImport(page)
  await page.getByRole('tab', { name: /^In this set/ }).click()
  await expect(
    page
      .getByRole('group', { name: 'Samples' })
      .getByRole('radio', { name: /^Rim(_\d+)?, slot \d+$/ }),
  ).toBeAttached()
})
