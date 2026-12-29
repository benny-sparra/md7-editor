/**
 * axe in a real browser, for what jsdom can't judge without a layout: the contrast of the text as
 * it is drawn, dimming included, and whether what scrolls can be reached from the keyboard. The
 * other rules run in src/test/accessibility.a11y.test.tsx.
 */
import { expect, test, type Page } from '@playwright/test'
import axe from 'axe-core'

async function expectReadable(page: Page) {
  await page.evaluate(axe.source)
  const problems = await page.evaluate(async () => {
    const { axe: runner } = window as unknown as { axe: typeof axe }
    const { violations } = await runner.run(document, {
      runOnly: ['color-contrast', 'scrollable-region-focusable'],
    })
    return violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))
  })
  expect(problems).toEqual([])
}

// Everything at rest, so nothing is caught part way through fading in.
test.use({ contextOptions: { reducedMotion: 'reduce' } })

for (const path of ['/', '/kit', '/samples', '/patches', '/settings']) {
  test(`keeps ${path} readable`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('button', { name: /My first set/ }).first()).toBeVisible()
    await expect(page.getByText('Loading…')).toHaveCount(0)
    await expectReadable(page)
  })
}

test('keeps the MIDI log readable, and scrollable from the keyboard', async ({ page }) => {
  await page.goto('/?emulator=1')
  await page.getByRole('button', { name: 'Virtual MD-7' }).click()
  const key = page.getByRole('button', { name: /^Virtual MD-7 key/ }).first()
  for (let press = 0; press < 12; press++) await key.press('Enter')
  await page.getByRole('button', { name: 'MIDI log' }).click()
  await expect(page.getByRole('region', { name: 'MIDI message log' })).toBeVisible()
  await expectReadable(page)
})
