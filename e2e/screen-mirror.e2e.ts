/**
 * The screen mirror in the Learn the MD-7 guide, against the emulator's virtual MD-7, which tours
 * its modes every few seconds while a host subscribes (docs/plan/sysex-sync.md §7, E7).
 */
import { expect, test } from '@playwright/test'

test('mirrors the MD-7’s screen and follows its mode', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'Learn the MD-7' }).click()
  const guide = page.getByRole('complementary', { name: 'Learn the MD-7' })

  const toggle = guide.getByRole('switch', { name: 'Show my MD-7’s screen' })
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(toggle).toBeChecked()

  const picture = guide.getByRole('img', { name: 'Your MD-7’s screen: Free Play, main page' })
  await expect(picture).toBeVisible()
  await expect(guide.getByRole('list', { name: 'Text on your MD-7’s screen' })).toContainText(
    'Demo Patch',
  )
  // Drawn by the editor from what the MD-7 says it draws, so its text is real text.
  await expect(picture.getByText('FREE PLAY')).toBeVisible()

  // The emulator moves on to the Looper; the guide follows.
  await expect(guide.getByRole('img', { name: /^Your MD-7’s screen: Looper/ })).toBeVisible({
    timeout: 8000,
  })
  await expect(guide.getByRole('tab', { name: 'Drum Looper' })).toHaveAttribute(
    'aria-selected',
    'true',
  )

  // Remembered, and off again from the keyboard.
  await page.reload()
  await page.getByRole('button', { name: 'Learn the MD-7' }).click()
  await expect(toggle).toBeChecked()
  await toggle.focus()
  await page.keyboard.press('Space')
  await expect(guide.getByRole('img', { name: /^Your MD-7’s screen/ })).toHaveCount(0)
})
