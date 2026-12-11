/** The editor settings dropped down from the header: its sections, the language and closing it. */
import { expect, test } from '@playwright/test'

test('opens the editor settings, switches to American English and closes', async ({ page }) => {
  // The emulator's demo set is open on Samples, so the card's backup shows too.
  await page.goto('/samples?emulator=1')
  const trigger = page.getByRole('button', { name: 'Editor settings' })
  await trigger.click()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeFocused()

  await expect(settings.getByRole('region', { name: 'MD-7 link' }).getByRole('status')).toHaveText(
    'Connected: listening to the MD-7.',
  )
  await expect(
    settings.getByRole('region', { name: 'Backup' }).getByRole('button', { name: 'Download zip' }),
  ).toBeVisible()
  await expect(settings.getByRole('region', { name: 'Local storage' })).toContainText(/ of /)
  await expect(settings.getByRole('region', { name: 'This browser' })).toContainText(
    /Web MIDI\s*\(available\)/,
  )

  // The language applies at once, behind the open panel.
  await expect(page.getByRole('switch', { name: 'Favourites only' })).toBeVisible()
  const language = settings.getByRole('combobox', { name: 'Language' })
  await language.selectOption('en-US')
  await expect(page.getByRole('switch', { name: 'Favorites only' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US')
  await expect(language.getByRole('option', { selected: true })).toHaveText('American English')

  await settings.getByRole('button', { name: 'Close' }).click()
  await expect(settings).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')

  await page.keyboard.press('Enter')
  await expect(settings).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()
  await expect(trigger).toBeFocused()

  // The choice is kept for the next visit.
  await page.reload()
  await expect(page.getByRole('switch', { name: 'Favorites only' })).toBeVisible()
})

test('closes the editor settings on a press outside', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'Editor settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings).toBeVisible()
  await page.getByRole('heading', { name: 'Pads' }).click({ force: true })
  await expect(settings).toBeHidden()
})

test('leaves connecting MIDI to the header until it has been asked for', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Connect MIDI' })).toBeVisible()
  await page.getByRole('button', { name: 'Editor settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByRole('region', { name: 'This browser' })).toBeVisible()
  await expect(settings.getByRole('region', { name: 'MD-7 link' })).toHaveCount(0)

  // A phone-width window has no MIDI box in the header, so the settings offer the connection.
  await page.setViewportSize({ width: 390, height: 720 })
  await expect(page.getByRole('group', { name: 'MIDI' })).toBeHidden()
  await expect(
    settings.getByRole('region', { name: 'MD-7 link' }).getByRole('button', {
      name: 'Connect MIDI',
    }),
  ).toBeVisible()
})
