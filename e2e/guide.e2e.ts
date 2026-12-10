/** The "Learn the MD-7" guide in the MD-7 screen window, with the emulator (`?emulator=1`). */
import { expect, test } from '@playwright/test'

test('learns the Free Play page, then shows the notes on the mirrored screen', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await page.getByRole('button', { name: 'MD-7 screen', exact: true }).click()
  const window = page.getByRole('complementary', { name: 'MD-7 screen' })
  await window.getByRole('tab', { name: 'Learn the MD-7' }).click()

  const picture = window.getByRole('img', { name: 'Sample MD-7 screen: Free Play' })
  await expect(picture).toBeVisible()
  const marker = window.getByRole('button', { name: '5. Filter' })
  const note = window.getByRole('button', { name: 'Filter', exact: true })

  // The marker sits over its label on the screen.
  const [markerBox, labelBox] = await Promise.all([
    marker.boundingBox(),
    picture.getByText('FILT', { exact: true }).boundingBox(),
  ])
  const centre = labelBox!.x + labelBox!.width / 2
  expect(centre).toBeGreaterThan(markerBox!.x)
  expect(centre).toBeLessThan(markerBox!.x + markerBox!.width)

  await note.hover()
  await expect(marker).toHaveAttribute('aria-current', 'true')
  await window.getByRole('button', { name: '2. Sound' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(window.getByRole('button', { name: '3. Bend' })).toBeFocused()
  await expect(window.getByRole('button', { name: 'Bend', exact: true })).toHaveAttribute(
    'aria-current',
    'true',
  )

  await window.getByRole('tab', { name: 'Live screen' }).click()
  await window.getByRole('button', { name: 'Connect' }).click()
  await window.getByRole('button', { name: 'Show notes' }).click()
  await expect(window.getByRole('img', { name: 'MD-7 screen: Free Play' })).toBeVisible()
  await expect(window.getByRole('toolbar', { name: 'Notes on the screen' })).toBeVisible()
  await window.getByRole('button', { name: 'Show notes' }).click()
  await expect(window.getByRole('toolbar', { name: 'Notes on the screen' })).toBeHidden()
})
