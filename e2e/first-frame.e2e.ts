/**
 * What shows before the app has loaded: each screen's first frame, in its HTML (src/prerender.tsx),
 * and what happens when part of the app is gone.
 */
import { expect, test } from '@playwright/test'

const SCREENS = ['/', '/kit', '/samples', '/patches', '/settings']

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false })

  for (const path of SCREENS) {
    test(`has a first frame at ${path}`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1, name: 'MD-7 Editor' })).toBeVisible()
      const current = page.getByRole('navigation', { name: 'Screens' }).locator('[aria-current]')
      if (path === '/settings') await expect(current).toHaveCount(0)
      else await expect(current).toHaveAttribute('href', path)
    })
  }

  test('shows Home’s welcome', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Welcome to the MD-7 Editor' })).toBeVisible()
  })
})

test.describe('in French', () => {
  test.use({ locale: 'fr-FR' })

  test('keeps the English frame from a reader of another language', async ({ page }) => {
    // The app never arrives, so what shows is the frame alone.
    await page.route('**/assets/*.js', (route) => route.abort())
    await page.goto('/')
    await expect(page.locator('#sets-title')).toBeAttached()
    await expect(page.locator('#sets-title')).toBeHidden()
  })

  test('shows the app once it is in French', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('navigation', { name: 'Écrans' })).toBeVisible()
  })
})

for (const path of SCREENS) {
  test(`doesn't move ${path} about as it loads`, async ({ page }) => {
    await page.addInitScript(() => {
      const shifts: number[] = []
      Object.assign(window, { shifts })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          shifts.push((entry as unknown as { value: number }).value)
      }).observe({ type: 'layout-shift', buffered: true })
    })
    await page.goto(path)
    // The example set a first visit makes is the last thing to arrive.
    await expect(page.getByRole('button', { name: /My first set/ }).first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    const total = await page.evaluate(() =>
      (window as unknown as { shifts: number[] }).shifts.reduce((sum, value) => sum + value, 0),
    )
    // Google's "good" is 0.1; what's left here is the odd line settling as its text arrives.
    expect(total).toBeLessThan(0.03)
  })
}

test('takes a press only once something will answer it', async ({ page }) => {
  // Holds the app back, so the frame stays up.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/assets/*.js', async (route) => {
    await held
    await route.continue()
  })
  await page.goto('/kit', { waitUntil: 'commit' })
  await expect(page.locator('#root nav')).toBeVisible()
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => document.querySelector('#root :focus'))).toBeNull()

  release()
  await page.getByRole('button', { name: 'Editor settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
})

test('says so, and offers to reload, when a screen’s code is gone', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /My first set/ }).first()).toBeVisible()
  // As after a new version of the site replaces the files this tab knows about.
  await page.route('**/assets/*.js', (route) => route.fulfill({ status: 404 }))
  await page.getByRole('link', { name: 'Synth' }).click()
  const message = page.getByRole('alert').filter({ hasText: 'This part of the editor didn’t open' })
  await expect(message).toBeVisible()

  await page.getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome to the MD-7 Editor' })).toBeVisible()
  await expect(message).toHaveCount(0)

  await page.getByRole('link', { name: 'Synth' }).click()
  await page.unroute('**/assets/*.js')
  await message.getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Synth' })).toBeVisible()
})
