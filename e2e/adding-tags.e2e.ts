/**
 * Tagging phase 1a (docs/plan/tagging.md §4.1): one Tags… picker wherever a sample shows. The
 * Library says what tags are for while there are none, and the chosen row's Tags… adds one from the
 * keyboard; the import tray tags what it brought in; a chosen slot's Tag button, its edit area's
 * Tags tab and a kit key's menu tag the Library sample behind them.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { md7Wav } from '../src/test/fixtures/wav.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'
import { closeImport, openImport } from './support/samples.ts'

test('tags samples from the Library rows, the import tray, a chosen slot and a kit key’s menu', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Samples' }).click()

  // No tags yet: the Library says what they're for. The picked row's Tags… is its one tab stop.
  await page.getByRole('tab', { name: /^Library/ }).click()
  await expect(page.getByText(/^No tags yet\. Tag samples to find them/)).toBeVisible()
  const list = page.getByRole('group', { name: 'Samples' })
  await list.getByText('CHH', { exact: true }).click()
  await page.keyboard.press('Tab')
  const chhTags = list.getByRole('button', { name: 'Tags for CHH' })
  await expect(chhTags).toBeFocused()
  await page.keyboard.press('Enter')
  const field = page.getByRole('textbox', { name: 'New tag' })
  await expect(field).toBeFocused()
  await field.fill('hats')
  await expect(page.getByRole('button', { name: 'Add tag “hats”' })).toBeVisible()
  await field.press('Enter')
  await expect(page.getByRole('status').getByText('Tagged 1 sample hats.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(field).toBeHidden()
  await expect(chhTags).toBeFocused()
  // The chosen sample shows its tag beside its name, and the tag filter has a chip for it.
  await expect(page.getByRole('list', { name: 'Tags for CHH' })).toHaveText('hats')
  await expect(
    page
      .getByRole('group', { name: 'Filter by tag' })
      .getByRole('button', { name: /^hats, 1 sample/ }),
  ).toBeVisible()

  // The import tray tags everything it brought in, after the import.
  await openImport(page)
  await page.getByLabel('Choose files or zips').setInputFiles([
    { name: 'Rim 1.wav', mimeType: 'audio/wav', buffer: Buffer.from(md7Wav(4900)) },
    { name: 'Rim 2.wav', mimeType: 'audio/wav', buffer: Buffer.from(md7Wav(4901)) },
  ])
  const tray = page.getByRole('list', { name: 'Import queue' })
  await expect(tray.getByText('Ready as-is')).toHaveCount(2)
  await page.getByRole('button', { name: 'Tag these 2…' }).click()
  await page.getByRole('textbox', { name: 'New tag' }).fill('rims')
  await page.getByRole('textbox', { name: 'New tag' }).press('Enter')
  await page.keyboard.press('Escape')
  await expect(tray.getByText('Tags: rims')).toHaveCount(2)
  await closeImport(page)

  // A chosen slot's Tag button, beside its name, tags the Library sample in it.
  await page.getByRole('tab', { name: /^In this set/ }).click()
  await list.getByText('KICK', { exact: true }).click()
  await page.getByRole('button', { name: 'Tag KICK' }).click()
  const slotDialog = page.getByRole('dialog', { name: 'Tags for KICK' })
  await expect(slotDialog.getByRole('textbox', { name: 'New tag' })).toBeFocused()
  await slotDialog.getByRole('checkbox', { name: 'rims' }).click()
  // The picker stays open while the chosen sample's tags change.
  await expect(slotDialog.getByRole('checkbox', { name: 'rims' })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(slotDialog).toBeHidden()
  await expect(page.getByRole('list', { name: 'Tags for KICK' })).toHaveText('rims')

  // The slot's edit area has a Tags tab: a New tag field over chips to take a tag off.
  await page.getByRole('button', { name: 'Edit KICK' }).click()
  const area = page.getByRole('region', { name: 'Edit KICK.wav' })
  const editor = page.getByRole('dialog', { name: 'KICK' })
  const before = await editor.boundingBox()
  await area.getByRole('tab', { name: 'Tags' }).click()
  const panel = area.getByRole('tabpanel', { name: 'Tags' })
  // The dialog keeps its size from tab to tab.
  await expect(panel).toBeVisible()
  expect(await editor.boundingBox()).toEqual(before)
  const chips = panel.getByRole('list', { name: 'Tags on KICK.wav' })
  await expect(chips).toHaveText('rims')
  // Typing opens a menu of the Library's tags; Down and Enter add one.
  const newTag = panel.getByRole('combobox', { name: 'New tag' })
  await newTag.fill('ha')
  await expect(panel.getByRole('listbox', { name: 'Tags in the Library' })).toHaveText(/hats/)
  await newTag.press('ArrowDown')
  await newTag.press('Enter')
  await expect(chips).toHaveText(/rims\s*hats/)
  await chips.getByRole('button', { name: 'Take hats off KICK.wav' }).click()
  await expect(chips).toHaveText('rims')
  await expect(chips.getByRole('button', { name: 'Take rims off KICK.wav' })).toBeFocused()

  // So does a kit key's menu, and the Library shows both.
  await editor.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: 'Key C4 actions' }).click()
  await page.getByRole('menuitem', { name: 'Tags…' }).click()
  const keyDialog = page.getByRole('dialog', { name: 'Tags for KICK.wav' })
  await expect(keyDialog.getByRole('checkbox', { name: 'rims' })).toBeChecked()
  await keyDialog.getByRole('textbox', { name: 'New tag' }).fill('boom')
  await keyDialog.getByRole('textbox', { name: 'New tag' }).press('Enter')
  await expect(keyDialog.getByRole('checkbox', { name: 'boom' })).toBeChecked()
  await keyDialog.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: /^Library/ }).click()
  await list.getByText('KICK', { exact: true }).click()
  await expect(page.getByRole('list', { name: 'Tags for KICK' })).toHaveText(/rims\s*boom/)
})
