/** The shared controls: info tips (native popovers) and rockers (tabs as one tab stop). */
import { expect, test } from '@playwright/test'

test('opens an info tip from the keyboard and the pointer', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  const button = page.getByRole('button', { name: 'More information' })
  const tip = page.getByRole('note').filter({ hasText: 'The MD-7 reads the kit when it starts.' })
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

test('moves through the Samples views with the arrow keys, Home and End', async ({ page }) => {
  await page.goto('/samples?emulator=1')
  const views = page.getByRole('tablist', { name: 'Samples views' })
  const tab = (name: RegExp) => views.getByRole('tab', { name })
  await expect(tab(/^Slots/)).toHaveAttribute('aria-selected', 'true')
  // One tab stop: only the selected tab is in the tab order.
  await expect(tab(/^Import/)).toHaveAttribute('tabindex', '-1')
  await expect(tab(/^Library/)).toHaveAttribute('tabindex', '-1')

  await tab(/^Slots/).focus()
  await page.keyboard.press('ArrowDown')
  await expect(tab(/^Import/)).toBeFocused()
  await expect(tab(/^Import/)).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: 'Import' })).toBeVisible()

  await page.keyboard.press('End')
  await expect(tab(/^Library/)).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: /^Library/ })).toBeVisible()

  // The ends wrap round.
  await page.keyboard.press('ArrowRight')
  await expect(tab(/^Slots/)).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(tab(/^Library/)).toBeFocused()

  await page.keyboard.press('Home')
  await expect(tab(/^Slots/)).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: 'Slots' })).toBeVisible()
  await expect(tab(/^Import/)).toHaveAttribute('tabindex', '-1')

  // Tab leaves the rocker rather than stepping through its tabs.
  await page.keyboard.press('Tab')
  await expect(views.getByRole('tab').and(page.locator(':focus'))).toHaveCount(0)
})

test('switches the Kit crates with the arrow keys, Home and End', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  const crates = page.getByRole('tablist', { name: 'Slot crates' })
  const tab = (name: RegExp) => crates.getByRole('tab', { name })
  const panel = page.getByRole('tabpanel')

  await tab(/^All/).focus()
  await page.keyboard.press('ArrowDown')
  await expect(tab(/^Favourites/)).toBeFocused()
  await expect(panel).toContainText('No favourite slots. Star samples on the Samples screen.')

  await page.keyboard.press('End')
  await expect(tab(/^Unused/)).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('button', { name: /^Put slot 264, CONGA_LO\.wav/ })).toBeVisible()
  await expect(panel.getByRole('button', { name: /^Put slot 258, KICK\.wav/ })).toHaveCount(0)

  await page.keyboard.press('Home')
  await expect(tab(/^All/)).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('button', { name: /^Put slot 258, KICK\.wav/ })).toBeVisible()
})

test('goes from an empty Library to Import from the keyboard', async ({ page }) => {
  await page.goto('/samples?emulator=0')
  await page.getByRole('tab', { name: /^Library/ }).click()
  await expect(page.getByText('No samples yet.')).toBeVisible()
  await expect(page.getByRole('searchbox', { name: 'Search the library' })).toBeHidden()

  await page.getByRole('button', { name: 'Import audio' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('tab', { name: 'Import' })).toBeFocused()
  await expect(page.getByRole('tabpanel', { name: 'Import' })).toBeVisible()
})
