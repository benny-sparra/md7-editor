/**
 * Several sets on one card (docs/plan/sysex-sync.md §5), with the real File System Access code
 * against a seeded card in OPFS.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { applyToCard, openCardAsSet } from './support/sets.ts'
import { slotTile } from './support/samples.ts'

interface Manifest {
  slots: { slot: number; file: string }[]
}

test('puts a second set on a card and switches back to the first from the keyboard', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  const manifest = async () =>
    JSON.parse((await readCardFile(page, 'typical', 'load_info.json')) ?? '{}') as Manifest
  const original = await manifest()

  // A copy of the card's set with its first slot's sample gone.
  await page.getByRole('button', { name: 'Actions for typical' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await page
    .getByRole('dialog', { name: 'Duplicate typical' })
    .getByRole('button', { name: 'Save' })
    .click()
  await expect(page.getByRole('button', { name: 'Set: typical copy' })).toBeVisible()
  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('group', { name: 'Samples' }).getByText('KICK', { exact: true }).click()
  await expect(slotTile(page, 258)).toBeChecked()
  await page.getByRole('button', { name: 'Remove from set…' }).click()
  await page
    .getByRole('dialog', { name: 'Clear slot 258?' })
    .getByRole('button', { name: 'Clear slot' })
    .click()
  await applyToCard(page)

  await page.getByRole('link', { name: 'Home' }).click()
  const onCard = page.getByRole('list', { name: 'Your sets' })
  const first = onCard
    .getByRole('listitem')
    .filter({ has: page.getByRole('radio', { name: 'typical', exact: true }) })
  const copy = onCard.getByRole('listitem').filter({ hasText: 'typical copy' })
  await expect(copy).toContainText('Active')
  expect((await manifest()).slots).toHaveLength(original.slots.length - 1)

  await page.getByRole('button', { name: 'Set: typical copy' }).click()
  await expect(page.getByRole('option', { name: /^typical copy/ })).toContainText('Active on card')
  await expect(page.getByRole('option').nth(1)).toContainText('On card')
  await page.keyboard.press('Escape')

  const button = first.getByRole('button', { name: 'Make typical active' })
  await button.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Make typical active on typical?' })
  await dialog.getByRole('button', { name: 'Make active' }).press('Enter')

  await expect(
    page.getByRole('status').filter({ hasText: 'typical is now the active set' }),
  ).toBeVisible()
  await expect(first.getByRole('radio')).toBeFocused()
  await expect(first).toContainText('Active on card')
  expect((await manifest()).slots).toEqual(original.slots)
  expect(await readCardFile(page, 'typical', 'SETS/active')).not.toBeNull()
  // The set that was switched away from is still on the card.
  await expect(copy.getByRole('button', { name: 'Make typical copy active' })).toBeEnabled()
})
