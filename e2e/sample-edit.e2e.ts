/**
 * Sample editing (docs/plan/sample-editing.md): edit a slot's audio, save it as a new file next
 * to the old one, and apply the Set to the card so the slot plays the edit.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { applyToCard, openCardAsSet } from './support/sets.ts'

test('selects a range, fades it out, undoes, reverses and saves the edit', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('group', { name: 'Samples' }).getByText('KICK', { exact: true }).click()
  await page.getByRole('button', { name: 'Edit KICK' }).click()
  await page.getByRole('tab', { name: 'Edit audio' }).click()
  const editor = page.getByRole('group', { name: 'Edit audio' })
  const tools = editor.getByRole('toolbar', { name: 'Edit tools' })
  const edits = editor.getByRole('listitem')
  const effect = async (name: string) => {
    await tools.getByRole('button', { name: 'Effects' }).click()
    await page.getByRole('menuitem', { name }).click()
  }
  await editor.getByRole('button', { name: /^History/ }).click()

  await editor.getByRole('button', { name: 'Select all' }).click()
  await editor.getByRole('slider', { name: 'Selection start' }).focus()
  await page.keyboard.press('PageUp')
  await expect(editor.getByText(/^\d+–\d+ ms · \d+ ms$/)).toBeVisible()

  await effect('Adjustable fade…')
  const fade = page.getByRole('dialog', { name: 'Adjustable fade' })
  await fade.getByRole('combobox', { name: 'Direction' }).selectOption('out')
  await fade.getByRole('button', { name: 'Apply' }).click()
  await expect(edits).toHaveText([/^Faded out /])

  await tools.getByRole('button', { name: 'Undo' }).click()
  await expect(edits).toHaveCount(0)
  // The selection outlives the undo, so the reverse applies to it.
  await effect('Reverse')
  await expect(edits).toHaveText([/^Reversed \d+ to \d+ ms$/])

  // A playhead runs over the waveform while the edit plays. The edit is about 0.6 s, short enough
  // to end on its own before a busy runner sees the playhead, so loop it until Stop.
  await editor.getByRole('checkbox', { name: 'Loop' }).check()
  await tools.getByRole('button', { name: 'Play edit' }).click()
  await expect(editor.locator('[data-playhead]')).toBeVisible()
  await tools.getByRole('button', { name: 'Stop' }).click()
  await expect(editor.locator('[data-playhead]')).toHaveCount(0)

  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor.getByRole('status')).toContainText('Saved as kits/808/KICK-edit.wav.')
  await expect(page.getByRole('radio', { name: 'KICK-edit, slot 258' })).toBeAttached()

  await page
    .getByRole('dialog', { name: 'KICK-edit' })
    .getByRole('button', { name: 'Close' })
    .click()
  await applyToCard(page)

  const manifest = JSON.parse((await readCardFile(page, 'typical', 'load_info.json')) ?? '{}') as {
    slots: { slot: number; file: string }[]
  }
  // The edit joins the card's shared pool, in its top folder.
  expect(manifest.slots.find((slot) => slot.slot === 258)?.file).toBe('KICK-edit.wav')
  expect(await readCardFile(page, 'typical', 'KICK-edit.wav')).not.toBeNull()
  expect(await readCardFile(page, 'typical', 'kits/808/KICK.wav')).not.toBeNull()
})
