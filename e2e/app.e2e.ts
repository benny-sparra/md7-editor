import { expect, test } from '@playwright/test'

test('opens the editor shell', { tag: '@smoke' }, async ({ page, browserName }) => {
  await page.goto('/?emulator=0')
  await expect(page.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()

  // Chromium first: without the directory picker the app says so instead of half working.
  const notice = page.getByRole('alert').filter({ hasText: 'Use Chrome or Edge to edit a card' })
  if (browserName === 'firefox') {
    await expect(notice).toBeVisible()
    await page.getByRole('button', { name: 'More set and card actions' }).click()
    await expect(page.getByRole('menuitem', { name: 'New set from card' })).toBeDisabled()
  } else {
    await expect(notice).toHaveCount(0)
  }
})

test('closes a menu when its button is pressed again', async ({ page }) => {
  await page.goto('/?emulator=0')
  const button = page.getByRole('button', { name: 'More set and card actions' })
  const menu = page.getByRole('menu', { name: 'More set and card actions' })
  await button.click()
  await expect(menu.getByRole('menuitem').first()).toBeFocused()

  await button.click()
  await expect(button).toHaveAttribute('aria-expanded', 'false')
  await expect(menu).toBeHidden()

  await button.click()
  await expect(menu).toBeVisible()
})

test.describe('on a touchscreen', () => {
  test.use({ hasTouch: true })

  test('closes an info note when its icon is tapped again', async ({ page }) => {
    await page.goto('/patches?emulator=0')
    const button = page.getByRole('button', { name: 'About patch previews' })
    const note = page.locator(`[id="${await button.getAttribute('popovertarget')}"]`)
    await button.tap()
    await expect(note).toBeVisible()
    await button.tap()
    await expect(note).toBeHidden()
    await button.tap()
    await expect(note).toBeVisible()
  })
})

test('browses the factory patches', async ({ page }) => {
  await page.goto('/patches?emulator=0')
  // The 258 factory patches, and the nine example drums of a first visit's set.
  await expect(page.getByText('267 patches')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search patches and tags' }).fill('piano')
  await expect(
    page
      .getByRole('list', { name: 'Patches' })
      .getByRole('button', { name: /^(?!Play|Fav|Act).*piano/i })
      .first(),
  ).toBeVisible()
  await page.getByRole('tab', { name: /^Piano/ }).click()
  await expect(page.getByText(/^\d+ patch/)).toBeVisible()
})

test('loads its typefaces from its own origin', { tag: '@smoke' }, async ({ page, baseURL }) => {
  const remote: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol.startsWith('http') && url.origin !== new URL(baseURL!).origin) {
      remote.push(request.url())
    }
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  for (const face of ['400 1em Sora', '700 1em "Chakra Petch"', '400 1em "JetBrains Mono"']) {
    expect(await page.evaluate((font) => document.fonts.load(font), face), face).not.toHaveLength(0)
  }
  expect(remote).toEqual([])
})
