/**
 * Recording what the MD-7 plays to a MIDI file (docs/plan/unblocked-work.md §13), from the footer,
 * driven by the emulator's virtual MD-7 (`?emulator=1`).
 */
import { readFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

/** `[status, note]` of each note on and note off in a format 0 track's events. */
function notesIn(track: number[]): number[][] {
  const notes: number[][] = []
  let at = 0
  while (at < track.length) {
    // Skip the delta time: continuation bytes, then its last byte.
    while (track[at] & 0x80) at += 1
    at += 1
    const status = track[at]
    if (status === 0xff) {
      at += 3 + track[at + 2] // a meta event: type, length, data
      continue
    }
    if ((status & 0xe0) === 0x80) notes.push([status, track[at + 1]])
    at += (status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0 ? 2 : 3
  }
  return notes
}

test('records a take from the virtual MD-7 and saves it as a MIDI file', async ({ page }) => {
  await page.goto('/kit?emulator=1')
  await expect(page.getByText('MD-7 connected')).toBeVisible()
  await page.getByRole('button', { name: 'Virtual MD-7', exact: true }).click()
  const panel = page.getByRole('complementary', { name: 'Virtual MD-7' })

  const footer = page.getByRole('contentinfo')
  await footer.getByRole('button', { name: 'Record MIDI' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Recording what you play' }),
  ).toBeVisible()

  for (const key of ['C4', 'E4']) {
    await panel.getByRole('button', { name: `Virtual MD-7 key ${key}` }).focus()
    await page.keyboard.down('Space')
    await page.keyboard.up('Space')
  }
  await expect(footer.getByText('2 notes')).toBeVisible()

  const saved = page.waitForEvent('download')
  await footer.getByRole('button', { name: 'Stop and save' }).click()
  const download = await saved
  expect(download.suggestedFilename()).toMatch(/^md7-take-\d{8}-\d{6}\.mid$/)
  await expect(
    page.getByRole('status').filter({ hasText: 'Saved the take as a MIDI file.' }),
  ).toBeVisible()

  const file = await readFile(await download.path())
  expect(file.subarray(0, 4).toString('latin1')).toBe('MThd')
  // C4 then E4, each a note on and a note off, on channel 1.
  expect(notesIn([...file.subarray(22)])).toEqual([
    [0x90, 60],
    [0x80, 60],
    [0x90, 64],
    [0x80, 64],
  ])
})
