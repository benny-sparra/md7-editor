/**
 * The Sequencer's tracks and keys (docs/plan/sequencer.md). The MD-7 can't send or take a song yet, so the
 * header doesn't link to it and it opens by address.
 */
import { expect, test } from '@playwright/test'

test('puts notes on the open track, over more than one page, and opens another', async ({
  page,
}) => {
  await page.goto('/sequencer')
  const main = page.getByRole('main')
  await expect(main.getByRole('note').getByText('Needs firmware update')).toBeVisible()
  await main.getByRole('spinbutton', { name: 'Bars' }).fill('5')

  const note = (name: string) => main.getByRole('button', { name, exact: true })
  await note('Bar 4, step 4, C4').click()
  await expect(note('Bar 4, step 4, C4')).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('ArrowRight')
  await expect(note('Bar 5, step 1, C4')).toBeFocused()
  await page.keyboard.press('d')
  await expect(note('Bar 5, step 1, E4')).toHaveAttribute('aria-pressed', 'true')

  await note('Bar 5, step 1, C4').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(main.getByRole('grid', { name: 'Notes on track 2' })).toBeVisible()
  await expect(note('Bar 1, step 4, C4')).toBeFocused()
})
