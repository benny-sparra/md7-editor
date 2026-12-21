/**
 * The Sound design window and the Settings screen against the emulator's virtual
 * MD-7, which answers the SysEx parameter commands (docs/plan/sysex-sync.md §8, E6).
 */
import { expect, test } from '@playwright/test'

test('reads the MD-7 and changes its sound from the keyboard', async ({ page }) => {
  await page.goto('/?emulator=1')
  await page
    .getByRole('navigation', { name: 'Screens' })
    .getByRole('link', { name: 'Synth' })
    .click()

  const open = page.getByRole('button', { name: 'Sound design', exact: true })
  await open.press('Enter')
  const design = page.getByRole('complementary', { name: 'Sound design' })
  const cutoff = design.getByRole('slider', { name: 'Filter cutoff' })
  await expect(cutoff).toBeEnabled()
  await cutoff.focus()
  await page.keyboard.press('Home')
  await expect(cutoff).toHaveValue('0')
  await expect(cutoff).toHaveAttribute('aria-valuetext', '65 Hz')

  const bend = design.getByRole('slider', { name: 'Pitch bend' })
  await bend.focus()
  await page.keyboard.press('End')
  const centre = design.getByRole('button', { name: 'Centre bend' })
  await centre.focus()
  await page.keyboard.press('Enter')
  await expect(bend).toHaveValue('0')

  // It stays open over another screen. Its button isn't under it, and opens it again.
  const nav = page.getByRole('navigation', { name: 'Screens' })
  await nav.getByRole('link', { name: 'Pads' }).click()
  await expect(page).toHaveURL(/\/kit/)
  await expect(cutoff).toHaveValue('0')
  // The arrow keys move the window.
  const before = (await design.boundingBox())!
  await design.getByRole('button', { name: 'Move the Sound design window' }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await design.boundingBox())!.x).toBeLessThan(before.x)
  await cutoff.press('Escape')
  await expect(design).toHaveCount(0)
  await expect(open).toBeFocused()
  await open.click()
  await open.click()
  await expect(design).toHaveCount(0)
  await open.click()
  // The virtual MD-7 keeps what was set, so it reads back.
  await expect(cutoff).toBeEnabled()
  await expect(cutoff).toHaveValue('0')
})

test('opens old Sound links on the Sound design window', async ({ page }) => {
  await page.goto('/sound?emulator=1')
  await expect(page).toHaveURL(/\/patches\?emulator=1$/)
  await expect(page.getByRole('slider', { name: 'Filter cutoff' })).toBeEnabled()
})

test('shows every sound control without scrolling on a desktop page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/sound?emulator=1')
  const design = page.getByRole('complementary', { name: 'Sound design' })
  await expect(design.getByRole('slider', { name: 'Filter cutoff' })).toBeEnabled()
  for (const name of ['Filter cutoff', 'Release', 'Arp tempo']) {
    await expect(design.getByRole('slider', { name })).toBeInViewport({ ratio: 1 })
  }
})

test('fits a phone with the Sound design window', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/sound?emulator=1')
  const design = page.getByRole('complementary', { name: 'Sound design' })
  await expect(design.getByRole('slider', { name: 'Filter cutoff' })).toBeEnabled()
  const box = (await design.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(375)
  expect(box.y + box.height).toBeLessThanOrEqual(700)
  await design.getByRole('slider', { name: 'Arp tempo' }).scrollIntoViewIfNeeded()
  await design.getByRole('button', { name: 'Close Sound design' }).click()
  await expect(design).toHaveCount(0)
})

test('asks before turning USB audio on', async ({ page }) => {
  await page.goto('/settings?emulator=1')
  const main = page.getByRole('main')
  const audio = main.getByRole('switch', { name: 'USB audio' })
  await expect(audio).toBeEnabled()
  await audio.click()

  const ask = page.getByRole('dialog', { name: 'Turn USB audio on?' })
  await expect(ask.getByRole('button', { name: 'Keep USB audio off' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  await expect(audio).toHaveAttribute('aria-checked', 'false')

  // MIDI channel lives on the firmware's MIDI page, so it is editable.
  await expect(main.getByRole('slider', { name: 'MIDI channel' })).toBeEnabled()
})
