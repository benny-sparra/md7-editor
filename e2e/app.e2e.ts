import { expect, test } from '@playwright/test'

test('opens the editor shell', { tag: '@smoke' }, async ({ page, browserName }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()

  // Chromium first: without the directory picker the app says so instead of half working.
  const notice = page.getByRole('alert').filter({ hasText: 'Use Chrome or Edge to edit a card' })
  if (browserName === 'firefox') {
    await expect(notice).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open card' })).toBeDisabled()
  } else {
    await expect(notice).toHaveCount(0)
  }
})

test('browses the factory patches', async ({ page }) => {
  await page.goto('/patches')
  await expect(page.getByText('258 patches')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search patches' }).fill('piano')
  await expect(
    page.getByRole('table', { name: 'Patches' }).getByRole('cell', { name: /piano/i }).first(),
  ).toBeVisible()
  await page.getByRole('tab', { name: /^Piano/ }).click()
  await expect(page.getByText(/^\d+ patch/)).toBeVisible()
})
