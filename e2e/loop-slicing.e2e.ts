/**
 * Loop slicing (docs/plan/loop-slicing.md): slice the card's breakbeat into a kit from the
 * Library, adjust a point from the keyboard, join two pieces, make the kit, and apply it to the
 * card so the pieces play from C4 upwards; and cut it into equal parts instead.
 */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { applyToCard, openCardAsSet } from './support/sets.ts'

test('slices a loop into pieces on consecutive kit keys and applies them to the card', async ({
  page,
}) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: /^Library/ }).click()
  await page.getByRole('group', { name: 'Samples' }).getByText('BREAK_96', { exact: true }).click()
  // Slicing is in the chosen sample's menu.
  const menu = page.getByRole('button', { name: 'BREAK_96 actions' })
  const open = async () => {
    await menu.click()
    await page.getByRole('menuitem', { name: 'Slice into kit…' }).click()
  }
  const dialog = page.getByRole('dialog', { name: 'Slice BREAK_96 into a kit' })

  // Escape closes the dialog and focus goes back to the menu it was opened from.
  await open()
  await expect(dialog.getByRole('slider', { name: 'Start of piece 1' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(menu).toBeFocused()

  await open()
  const status = dialog.getByRole('status')
  await expect(status).toHaveText(
    /^Found \d+ hits\. Kept the 13 strongest\. 13 pieces, on C4–C5\.$/,
  )
  const pieces = dialog.getByRole('radiogroup', { name: 'Pieces' }).getByRole('radio')
  await expect(pieces).toHaveCount(13)

  // Choose the third piece from the keyboard, then move its start earlier.
  await pieces.first().focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(pieces.nth(2)).toBeChecked()
  await page.keyboard.press('Tab')
  const start = dialog.getByRole('slider', { name: 'Start of piece 3' })
  await expect(start).toBeFocused()
  const before = Number(await start.getAttribute('aria-valuenow'))
  await page.keyboard.press('PageDown')
  await expect
    .poll(async () => Number(await start.getAttribute('aria-valuenow')))
    .toBeLessThan(before)

  // Join the fifth piece to the fourth: twelve pieces, on C4 to B4.
  await pieces.nth(2).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(pieces.nth(4)).toBeChecked()
  await dialog.getByRole('button', { name: 'Join with previous' }).click()
  await expect(pieces).toHaveCount(12)
  await expect(status).toContainText('12 pieces, on C4–B4.')

  await dialog.getByRole('button', { name: 'Make kit' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Made 12 samples from BREAK_96 and put them on C4–B4.')).toBeVisible()
  await expect(
    page.getByRole('group', { name: 'Samples' }).getByRole('radio', { name: /^BREAK_96-12/ }),
  ).toBeVisible()

  await page.getByRole('link', { name: 'Pads' }).click()
  await expect(page.getByRole('button', { name: 'C4: BREAK_96-01.wav' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'B4: BREAK_96-12.wav' })).toBeVisible()
  // The thirteenth key keeps what it had.
  await expect(page.getByRole('button', { name: 'C5: Empty' })).toBeVisible()

  await applyToCard(page)
  const manifest = JSON.parse((await readCardFile(page, 'typical', 'load_info.json')) ?? '{}') as {
    kit: number[]
    slots: { slot: number; file: string; start: number; end: number }[]
  }
  for (let key = 0; key < 12; key++) {
    const record = manifest.slots.find((slot) => slot.slot === manifest.kit[key])
    const file = `BREAK_96-${String(key + 1).padStart(2, '0')}.wav`
    expect(record).toMatchObject({ file, start: 0, end: 0 })
    expect(await readCardFile(page, 'typical', file)).not.toBeNull()
  }
  expect(manifest.kit[12]).toBe(65535)
})

test('cuts a loop into equal parts without moving the waveform', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: /^Library/ }).click()
  await page.getByRole('group', { name: 'Samples' }).getByText('BREAK_96', { exact: true }).click()
  await page.getByRole('button', { name: 'BREAK_96 actions' }).click()
  await page.getByRole('menuitem', { name: 'Slice into kit…' }).click()

  const dialog = page.getByRole('dialog', { name: 'Slice BREAK_96 into a kit' })
  const status = dialog.getByRole('status')
  const pieces = dialog.getByRole('radiogroup', { name: 'Pieces' }).getByRole('radio')
  const sensitivity = dialog.getByRole('slider', { name: 'Sensitivity' })
  const count = dialog.getByRole('slider', { name: 'Number of pieces' })
  const snap = dialog.getByRole('button', { name: 'Snap to zero crossings' })
  const play = dialog.getByRole('button', { name: 'Play loop' })
  await expect(sensitivity).toBeVisible()
  await expect(count).toBeHidden()
  await expect(pieces).toHaveCount(13)
  const places = () => Promise.all([snap, play, status].map((control) => control.boundingBox()))
  const before = await places()

  await dialog.getByRole('radio', { name: 'Hits' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(dialog.getByRole('radio', { name: 'Equal parts' })).toBeChecked()
  await expect(sensitivity).toBeHidden()
  await expect(status).toHaveText('8 equal pieces, on C4–G4.')
  expect(await places()).toEqual(before)

  // Tab skips the hidden slider. Four parts, then one split and one start moved.
  await page.keyboard.press('Tab')
  await expect(count).toBeFocused()
  for (let press = 0; press < 4; press++) await page.keyboard.press('ArrowLeft')
  await expect(pieces).toHaveCount(4)
  await expect(status).toHaveText('4 equal pieces, on C4–D♯4.')
  expect(await places()).toEqual(before)

  await pieces.first().focus()
  await page.keyboard.press('End')
  await dialog.getByRole('button', { name: 'Split piece' }).click()
  await expect(status).toHaveText('5 pieces, on C4–E4.')
  const start = dialog.getByRole('slider', { name: 'Start of piece 5' })
  const from = Number(await start.getAttribute('aria-valuenow'))
  await start.focus()
  await page.keyboard.press('PageUp')
  await expect
    .poll(async () => Number(await start.getAttribute('aria-valuenow')))
    .toBeGreaterThan(from)

  await dialog.getByRole('button', { name: 'Make kit' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Made 5 samples from BREAK_96 and put them on C4–E4.')).toBeVisible()
  await page.getByRole('link', { name: 'Pads' }).click()
  await expect(page.getByRole('button', { name: 'E4: BREAK_96-05.wav' })).toBeVisible()
})
