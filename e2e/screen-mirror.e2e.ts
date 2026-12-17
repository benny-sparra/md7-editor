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
  // Painted: the emulator's Free Play screen is blue with white text.
  await expect
    .poll(() =>
      picture.evaluate((canvas: HTMLCanvasElement) => {
        const [r, g, b] = canvas.getContext('2d')!.getImageData(400, 130, 1, 1).data
        return [r, g, b]
      }),
    )
    .toEqual([16, 40, 90])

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
