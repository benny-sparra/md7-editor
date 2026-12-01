import { expect, test } from '@playwright/test'

test('opens the editor shell', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeVisible()
})
