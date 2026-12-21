/**
 * The Sequencer's tracks and keys (docs/plan/sequencer.md). The MD-7 can't send or take a song yet, so the
 * header doesn't link to it and it opens by address.
 */
import { expect, test } from '@playwright/test'

test('puts notes on steps from the keyboard, over more than one page', async ({ page }) => {
  await page.goto('/sequencer')
  const main = page.getByRole('main')
  await expect(main.getByRole('note').getByText('Needs firmware update')).toBeVisible()
  await main.getByRole('spinbutton', { name: 'Bars' }).fill('5')

  const button = (name: string) => main.getByRole('button', { name, exact: true })
  await button('Track 1, bar 4, step 4: empty').click()
  await button('E4').click()
  await button('Track 1, bar 4, step 4: E4').focus()
  await page.keyboard.press('ArrowRight')
  await expect(button('Track 1, bar 5, step 1: empty')).toBeFocused()
  await page.keyboard.press('a')
  await expect(button('Track 1, bar 5, step 1: C4')).toBeFocused()
  await button('Earlier bars').click()
  await expect(button('Track 1, bar 4, step 4: E4')).toBeVisible()
})
