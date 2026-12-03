/** The MD-7 link (Kit screen and editor settings), driven by the emulator's virtual MD-7 (`?emulator=1`). */
import { expect, test } from '@playwright/test'

test('plays kit keys from the computer keyboard', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  const pad = page.getByRole('button', { name: /^E4:/ })
  await expect(pad).toHaveAttribute('aria-keyshortcuts', /^D /)
  await page.keyboard.down('d')
  await expect(pad).toHaveClass(/key-cap-lit/)
  await expect(pad).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.up('d')
  await expect(pad).not.toHaveClass(/key-cap-lit/)
})

test('lights kit keys the virtual MD-7 plays and logs them', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await expect(page.getByText('MD-7 connected')).toBeVisible()
  await page.getByRole('button', { name: 'Virtual MD-7', exact: true }).click()

  const panel = page.getByRole('complementary', { name: 'Virtual MD-7' })
  const pad = page.getByRole('button', { name: /^E4:/ })
  await panel.getByRole('button', { name: 'Virtual MD-7 key E4' }).hover()
  await page.mouse.down()
  await expect(pad).toHaveClass(/key-cap-lit/)
  await page.mouse.up()
  await expect(pad).not.toHaveClass(/key-cap-lit/)

  // Keyboard on the virtual panel plays keys too.
  await panel.getByRole('button', { name: 'Virtual MD-7 key C5' }).focus()
  await page.keyboard.down('Space')
  await expect(page.getByRole('button', { name: /^C5:/ })).toHaveClass(/key-cap-lit/)
  await page.keyboard.up('Space')

  // The link's details live in the editor settings.
  await page.getByRole('button', { name: 'Editor settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Editor settings' })
  await expect(settings.getByRole('status')).toHaveText('Connected: listening to the MD-7.')
  await expect(settings.getByTestId('monitor-channel')).toHaveText('1')
  await expect(settings.getByTestId('monitor-count')).toHaveText('2')
  await page.keyboard.press('Escape')
  await expect(settings).toBeHidden()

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
