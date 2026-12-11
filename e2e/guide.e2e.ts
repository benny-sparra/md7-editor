/** The "Learn the MD-7" guide window, with the emulator (`?emulator=1`). */
import { expect, test } from '@playwright/test'

test('learns the Free Play page from its notes', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'Learn the MD-7' }).click()
  const window = page.getByRole('complementary', { name: 'Learn the MD-7' })

  const picture = window.getByRole('img', { name: 'Sample MD-7 screen: Free Play' })
  await expect(picture).toBeVisible()
  const marker = window.getByRole('button', { name: '5. Filter' })
  const note = (title: string) => window.getByRole('heading', { name: title, exact: true })
  await expect(note('Disc mode')).toBeVisible()

  // The marker sits over its label on the screen.
  const [markerBox, labelBox] = await Promise.all([
    marker.boundingBox(),
    picture.getByText('FILT', { exact: true }).boundingBox(),
  ])
  const centre = labelBox!.x + labelBox!.width / 2
  expect(centre).toBeGreaterThan(markerBox!.x)
  expect(centre).toBeLessThan(markerBox!.x + markerBox!.width)

  await marker.hover()
  await expect(marker).toHaveAttribute('aria-current', 'true')
  await expect(note('Filter')).toBeVisible()
  await expect(note('Disc mode')).toBeHidden()

  await window.getByRole('button', { name: '2. Sound' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(window.getByRole('button', { name: '3. Bend' })).toBeFocused()
  await expect(note('Bend')).toBeVisible()
  await page.keyboard.press('End')
  await expect(note('Keys')).toBeVisible()
})
