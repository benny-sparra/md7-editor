/**
 * The Sound and Settings screens against the emulator's virtual MD-7, which answers the SysEx
 * parameter commands (docs/plan/sysex-sync.md §8, E6).
 */
import { expect, test } from '@playwright/test'

test('reads the MD-7 and changes its sound from the keyboard', async ({ page }) => {
  await page.goto('/?emulator=1')
  await page
    .getByRole('navigation', { name: 'Screens' })
    .getByRole('link', { name: 'Sound' })
    .click()

  const main = page.getByRole('main')
  const cutoff = main.getByRole('slider', { name: 'Filter cutoff' })
  await expect(cutoff).toBeEnabled()
  await cutoff.focus()
  await page.keyboard.press('Home')
  await expect(cutoff).toHaveValue('0')
  await expect(cutoff).toHaveAttribute('aria-valuetext', '65 Hz')

  const bend = main.getByRole('slider', { name: 'Pitch bend' })
  await bend.focus()
  await page.keyboard.press('End')
  const centre = main.getByRole('button', { name: 'Centre bend' })
  await centre.focus()
  await page.keyboard.press('Enter')
  await expect(bend).toHaveValue('0')

  // The virtual MD-7 keeps what was set, so it reads back after leaving the screen.
  const nav = page.getByRole('navigation', { name: 'Screens' })
  await nav.getByRole('link', { name: 'Pads' }).click()
  await nav.getByRole('link', { name: 'Sound' }).click()
  await expect(cutoff).toBeEnabled()
  await expect(cutoff).toHaveValue('0')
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

  // MIDI channel has no parameter page in the firmware yet.
  const channel = main.getByRole('slider', { name: 'MIDI channel' })
  await expect(channel).toBeDisabled()
  await expect(channel).toHaveAccessibleDescription(/^Needs firmware update.+ Needs: /)
})
