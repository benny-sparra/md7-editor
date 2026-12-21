/**
 * The MD-7 Screen window, live, against the emulator's virtual MD-7, which switches mode when asked
 * (docs/plan/sysex-sync.md §7, E7).
 */
import { expect, test } from '@playwright/test'

test('shows the MD-7’s screen with help on it, and switches its mode', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 Screen' })

  const picture = window.getByRole('img', { name: 'Your MD-7’s screen: Free Play, main page' })
  await expect(picture).toBeVisible()
  await expect(window.getByText('Live from your MD-7')).toBeVisible()
  // Drawn by the editor from what the MD-7 says it draws, so its text is real text.
  await expect(picture.getByText('FREE PLAY')).toBeVisible()

  // The arrows move along the modes; Enter switches the MD-7, and the window follows it.
  await window.getByRole('tab', { name: 'Free Play' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(picture).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(window.getByRole('img', { name: /^Your MD-7’s screen: Looper/ })).toBeVisible()
  await expect(window.getByRole('tab', { name: 'Drum Looper' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(window.getByRole('button', { name: '1. Voices' })).toBeVisible()

  // Help off is remembered.
  const help = window.getByRole('switch', { name: 'Show help' })
  await help.focus()
  await page.keyboard.press('Space')
  await expect(window.getByRole('toolbar', { name: 'Notes' })).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'MD-7 Screen', exact: true }).click()
  await expect(window.getByRole('img', { name: /^Your MD-7’s screen/ })).toBeVisible()
  await expect(help).not.toBeChecked()
})
