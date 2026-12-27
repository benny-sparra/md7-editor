/**
 * Every language on every screen: longer words must not be cut off by the box they sit in or push
 * the page sideways. English is the baseline the translations are measured against.
 */
import { expect, test, type Page } from '@playwright/test'

import de from '../src/i18n/locales/de.ts'
import enGB from '../src/i18n/locales/en-GB.ts'
import es from '../src/i18n/locales/es.ts'
import fr from '../src/i18n/locales/fr.ts'
import ptBR from '../src/i18n/locales/pt-BR.ts'
import uk from '../src/i18n/locales/uk.ts'
import zhHans from '../src/i18n/locales/zh-Hans.ts'

const locales = { 'en-GB': enGB, fr, es, de, 'pt-BR': ptBR, uk, 'zh-Hans': zhHans }
type Locale = keyof typeof locales

const screens = ['/', '/kit', '/samples', '/patches', '/monitor', '/effects', '/settings', '/sound']

/** Visible text whose own box hides part of it, apart from text that ends in an ellipsis. */
function clippedText(page: Page) {
  return page.evaluate(() => {
    const clipped: string[] = []
    for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
      const text = element.textContent?.trim()
      if (!text || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        continue
      // Text for screen readers only is cut to a 1px box on purpose.
      const box = element.getBoundingClientRect()
      if (box.width <= 1 || box.height <= 1 || element.closest('.sr-only')) continue
      const style = getComputedStyle(element)
      if (style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none') continue
      const hides = (overflow: string) => overflow === 'hidden' || overflow === 'clip'
      const wide = hides(style.overflowX) && element.scrollWidth > element.clientWidth + 1
      const tall = hides(style.overflowY) && element.scrollHeight > element.clientHeight + 1
      if (wide || tall)
        clipped.push(
          `${element.tagName.toLowerCase()}.${element.className}: “${text.slice(0, 60)}” ` +
            `${element.scrollWidth}×${element.scrollHeight} in ${element.clientWidth}×${element.clientHeight}`,
        )
    }
    return clipped
  })
}

const sidewaysOverflow = (page: Page) =>
  page.evaluate(() => {
    const root = document.documentElement
    return Math.max(0, root.scrollWidth - root.clientWidth)
  })

async function expectFits(page: Page, view: string) {
  expect.soft(await sidewaysOverflow(page), `${view} scrolls sideways`).toBeLessThanOrEqual(1)
  expect.soft(await clippedText(page), `${view} cuts off text`).toEqual([])
}

async function expectScreensFit(page: Page, locale: Locale) {
  const strings = locales[locale]
  await page.addInitScript(
    (language) => localStorage.setItem('md7-editor.language', language),
    locale,
  )
  // The virtual MD-7 brings a set with samples, so the lists have something in them.
  for (const screen of screens) {
    await page.goto(`${screen}?emulator=1`)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.getByRole('navigation', { name: strings.nav.label })).toBeVisible()
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
    await expect(page.getByText(strings.app.loadingScreen, { exact: true })).toHaveCount(0)
    await expectFits(page, screen)
  }
  await page.goto('/?emulator=1')
  await page.getByRole('button', { name: strings.app.editorSettings }).click()
  await expect(page.getByRole('dialog', { name: strings.editorSettings.title })).toBeVisible()
  await expectFits(page, 'settings menu')
}

for (const locale of Object.keys(locales) as Locale[]) {
  for (const [name, width] of [
    ['desktop', 1280],
    ['phone', 412],
  ] as const) {
    test(`fits ${locale} text on a ${name} screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      await expectScreensFit(page, locale)
    })
  }
}

// WCAG 1.4.10: the page reflows at 320 px without scrolling sideways. German and Ukrainian have
// the longest words.
for (const locale of ['de', 'uk'] as const) {
  test(`reflows ${locale} text at 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await expectScreensFit(page, locale)
  })
}
