/** Trim and tune on Samples (docs/v1-spec.md §5.3), on the emulator's demo set. */
import { expect, test } from '@playwright/test'

test('trims a slot with the pointer and the keyboard, plays it and shortens the slot', async ({
  page,
}) => {
  await page.goto('/samples?emulator=1')
  const row = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '258' }) })
  // The cells after the slot number: favourite, play, name and file, then length.
  const length = row.getByRole('cell').nth(3)
  await expect(length).toHaveText('0.60 s')
  await expect(row.getByRole('img', { name: 'Trimmed' })).toHaveCount(0)

  await row.getByRole('button', { name: 'KICK.wav: edit slot 258' }).click()
  const editor = page.getByRole('region', { name: 'Edit KICK.wav' })
  await expect(editor.getByRole('tab', { name: 'Trim and tune' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(editor.getByText('Loading waveform…')).toHaveCount(0)
  const start = editor.getByRole('slider', { name: 'Trim start' })
  const end = editor.getByRole('slider', { name: 'Trim end' })
  await expect(end).toHaveAttribute('aria-valuetext', 'End of file')

  // Drag the start marker about halfway in. 0.6 s at 48 kHz is 28,800 frames.
  const track = (await start.locator('..').boundingBox())!
  const handle = (await start.boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width / 2, handle.y + handle.height / 2, { steps: 5 })
  await page.mouse.up()
  const startFrame = Number(await start.getAttribute('aria-valuenow'))
  expect(startFrame).toBeGreaterThan(13_000)
  expect(startFrame).toBeLessThan(15_800)

  // Page Down steps the end back by a twentieth of the file: 1,440 frames, 30 ms.
  await end.focus()
  await page.keyboard.press('PageDown')
  await page.keyboard.press('PageDown')
  await expect(end).toHaveAttribute('aria-valuenow', '25920')
  await expect(end).toHaveAttribute('aria-valuetext', '540 ms (25,920 frames)')
  await expect(editor.getByRole('spinbutton', { name: 'End (ms)' })).toHaveValue('540')

  // The trimmed region is about 0.25 s, short enough to end on its own before a busy runner
  // sees the playhead. Looping keeps it playing until Stop, so the checks can't race the sound.
  await editor.getByRole('checkbox', { name: 'Loop' }).check()
  await editor.getByRole('button', { name: 'Play trimmed' }).click()
  await expect(editor.locator('[data-playhead]')).toBeVisible()
  await editor.getByRole('button', { name: 'Stop' }).click()
  await expect(editor.locator('[data-playhead]')).toHaveCount(0)

  await editor.getByRole('button', { name: 'Close' }).click()
  await expect(editor).toHaveCount(0)
  await expect(length).toContainText(`${((25_920 - startFrame) / 48_000).toFixed(2)} s`)
  await expect(row.getByRole('img', { name: 'Trimmed' })).toBeVisible()
})
