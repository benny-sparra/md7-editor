/** The live monitor driven by the emulator's virtual MD-7 (`?emulator=1`). */
import { expect, test } from '@playwright/test'

test('shows keys pressed on the virtual MD-7 on the key bed and in the log', async ({ page }) => {
  await page.goto('/?emulator=1#monitor')
  await expect(page.getByText('Connected: listening to the MD-7.')).toBeVisible()

  const panel = page.getByRole('complementary', { name: 'Virtual MD-7' })
  await panel.getByRole('combobox', { name: 'MIDI channel' }).selectOption('5')
  const key = panel.getByRole('button', { name: 'Virtual MD-7 key E4' })
  await key.hover()
  await page.mouse.down()
  await expect(page.getByRole('img', { name: 'E4, held' })).toBeVisible()
  await expect(page.getByText('Note on E4, velocity 100')).toBeVisible()
  await page.mouse.up()
  await expect(page.getByRole('img', { name: 'E4', exact: true })).toBeVisible()
  await expect(page.getByText('Note off E4')).toBeVisible()
  await expect(page.getByTestId('monitor-channel')).toHaveText('5')
  await expect(page.getByTestId('monitor-count')).toHaveText('1')

  // Keyboard on the virtual panel plays keys too.
  await panel.getByRole('button', { name: 'Virtual MD-7 key C5' }).focus()
  await page.keyboard.down('Space')
  await expect(page.getByRole('img', { name: 'C5, held' })).toBeVisible()
  await page.keyboard.up('Space')
  await expect(page.getByTestId('monitor-count')).toHaveText('2')
})
