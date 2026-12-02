/** The MD-7 link on the Kit screen, driven by the emulator's virtual MD-7 (`?emulator=1`). */
import { expect, test } from '@playwright/test'

test('lights kit keys the virtual MD-7 plays and logs them', async ({ page }) => {
  await page.goto('/?emulator=1#kit')
  await page.getByRole('button', { name: 'Open demo card' }).click()
  await expect(page.getByText('Connected: listening to the MD-7.')).toBeVisible()

  const panel = page.getByRole('complementary', { name: 'Virtual MD-7' })
  await panel.getByRole('combobox', { name: 'MIDI channel' }).selectOption('5')
  const pad = page.getByRole('button', { name: /^E4:/ })
  await panel.getByRole('button', { name: 'Virtual MD-7 key E4' }).hover()
  await page.mouse.down()
  await expect(pad).toHaveClass(/key-cap-lit/)
  await page.mouse.up()
  await expect(pad).not.toHaveClass(/key-cap-lit/)
  await expect(page.getByTestId('monitor-channel')).toHaveText('5')
  await expect(page.getByTestId('monitor-count')).toHaveText('1')

  // Keyboard on the virtual panel plays keys too.
  await panel.getByRole('button', { name: 'Virtual MD-7 key C5' }).focus()
  await page.keyboard.down('Space')
  await expect(page.getByRole('button', { name: /^C5:/ })).toHaveClass(/key-cap-lit/)
  await page.keyboard.up('Space')
  await expect(page.getByTestId('monitor-count')).toHaveText('2')

  // The message log opens from the footer.
  await page.getByRole('button', { name: /^MIDI log/ }).click()
  const log = page.getByRole('dialog', { name: 'MIDI message log' })
  await expect(log.getByText('Note on E4, velocity 100')).toBeVisible()
  await expect(log.getByText('Note off E4')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(log).toBeHidden()

  // The virtual MD-7 window drags by its title bar.
  const bar = panel.getByRole('heading', { name: 'Virtual MD-7' })
  const before = await panel.boundingBox()
  await bar.hover()
  await page.mouse.down()
  await page.mouse.move(200, 120, { steps: 4 })
  await page.mouse.up()
  const after = await panel.boundingBox()
  expect(after?.x).not.toBe(before?.x)
})
