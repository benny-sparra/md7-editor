/** The shared controls: info tips (native popovers) and rockers (tabs as one tab stop). */
import { expect, test } from '@playwright/test'

test('opens an info tip from the keyboard and the pointer', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'Edit KICK' }).click()
  const button = page.getByRole('button', { name: 'Trim help' })
  const tip = page.getByRole('note').filter({ hasText: 'Drag the markers' })
  await expect(tip).toBeHidden()

  await button.focus()
  await page.keyboard.press('Enter')
  await expect(tip).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(tip).toBeHidden()
  await expect(button).toBeFocused()

  await page.keyboard.press('Space')
  await expect(tip).toBeVisible()
  await page.keyboard.press('Space')
  await expect(tip).toBeHidden()

  await button.click()
  await expect(tip).toBeVisible()
  // A press anywhere else closes it.
  await page.getByRole('heading', { name: 'Pads' }).click({ force: true })
  await expect(tip).toBeHidden()
})

test('moves through the sample crates with the arrow keys, Home and End', async ({ page }) => {
  await page.goto('/samples?emulator=1')
  const crates = page.getByRole('tablist', { name: 'Sample crates' })
  const tab = (name: RegExp) => crates.getByRole('tab', { name })
  await expect(tab(/^In this set/)).toHaveAttribute('aria-selected', 'true')
  // One tab stop: only the selected tab is in the tab order.
  await expect(tab(/^Library/)).toHaveAttribute('tabindex', '-1')

  await tab(/^In this set/).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab(/^Library/)).toBeFocused()
  await expect(tab(/^Library/)).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: /^Library/ })).toBeVisible()

  await page.keyboard.press('End')
  const last = crates.getByRole('tab').last()
  await expect(last).toBeFocused()

  // The ends wrap round.
  await page.keyboard.press('ArrowRight')
  await expect(tab(/^In this set/)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(last).toBeFocused()

  await page.keyboard.press('Home')
  await expect(tab(/^In this set/)).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: /^In this set/ })).toBeVisible()
  await expect(tab(/^Library/)).toHaveAttribute('tabindex', '-1')

  // Tab leaves the rocker rather than stepping through its tabs.
  await page.keyboard.press('Tab')
  await expect(crates.getByRole('tab').and(page.locator(':focus'))).toHaveCount(0)
})

test('switches the Kit crates with the arrow keys, Home and End', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  const crates = page.getByRole('tablist', { name: 'Slot crates' })
  const tab = (name: RegExp) => crates.getByRole('tab', { name })
  const panel = page.getByRole('tabpanel')

  await tab(/^All/).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tab(/^Unused/)).toBeFocused()
  await page.keyboard.press('Home')
  await expect(tab(/^All/)).toBeFocused()

  await page.keyboard.press('End')
  await expect(tab(/^Unused/)).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('button', { name: /^Put slot 264, CONGA_LO\.wav/ })).toBeVisible()
  await expect(panel.getByRole('button', { name: /^Put slot 258, KICK\.wav/ })).toHaveCount(0)

  await page.keyboard.press('Home')
  await expect(tab(/^All/)).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('button', { name: /^Put slot 258, KICK\.wav/ })).toBeVisible()
})

test('edits a pad’s sample in a dialog, and narrows the list to favourites', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'Edit KICK' }).click()
  await expect(page.getByRole('slider', { name: 'Trim start' })).toBeVisible()
  // The computer keys choose and play the pads from the dialog too.
  await page.keyboard.press('w')
  await expect(page.getByRole('dialog', { name: 'SNARE' })).toBeVisible()
  await page.keyboard.press('a')
  await expect(page.getByRole('dialog', { name: 'KICK' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('slider', { name: 'Trim start' })).toHaveCount(0)

  const samples = page.getByRole('region', { name: 'Samples' })
  await samples.getByRole('button', { name: 'Favourite CLAP.wav' }).click()
  await samples.getByRole('switch', { name: 'Favourites only' }).click()
  await expect(samples.getByRole('listitem')).toHaveCount(1)
})
