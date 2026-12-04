/**
 * Chromium first (docs/plan/README.md §2): a browser without the directory picker, such as
 * Firefox, says plainly that it can't edit a card, and the card controls say why they're off.
 */
import { expect, test } from '@playwright/test'
import { newSetMenuItem } from './support/sets.ts'

test(
  'says what this browser can and can’t do',
  { tag: '@smoke' },
  async ({ page, browserName }) => {
    // The real device, not the emulator, whose demo card works without the picker.
    await page.goto('/?emulator=0')
    const notice = page.getByRole('alert').filter({ hasText: 'Use Chrome or Edge to edit a card' })
    // New set from card stays in New set's menu, saying why when it can't run.
    const fromCard = await newSetMenuItem(page, 'New set from card')
    if (browserName === 'firefox') {
      await expect(fromCard).toBeDisabled()
      await expect(fromCard).toHaveAccessibleDescription(/^Use Chrome or Edge to edit a card/)
    } else {
      await expect(fromCard).toBeEnabled()
    }
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'More ways to make a set' })).toBeFocused()
    await page.getByRole('button', { name: 'Editor settings' }).click()
    const browser = page.getByRole('dialog', { name: 'Settings' }).getByRole('region', {
      name: 'This browser',
    })

    if (browserName === 'firefox') {
      await expect(notice).toContainText(
        'This browser can’t open a folder for writing, so it can’t read or save the MD-7’s SD card. The patch browser and the other screens still work.',
      )
      await expect(browser.getByRole('listitem')).toContainText([
        /^Folder access\s*\(not available\)$/,
      ])
      // Making a set from scratch needs no card.
      await expect(page.getByRole('button', { name: 'New set', exact: true })).toBeEnabled()
    } else {
      await expect(notice).toHaveCount(0)
      await expect(browser.getByRole('listitem')).toHaveText([
        /^Web MIDI\s*\(available\)$/,
        /^Folder access\s*\(available\)$/,
        /^File storage\s*\(available\)$/,
        /^One-step renames\s*\(available\)$/,
      ])
    }
  },
)
