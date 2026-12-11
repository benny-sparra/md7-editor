/**
 * Loop slicing (docs/plan/loop-slicing.md): slice the card's breakbeat into a kit from the
 * Library, adjust a point from the keyboard, join two pieces, make the kit, and apply it to the
 * card so the pieces play from C4 upwards.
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
  await page
    .getByRole('group', { name: 'Library samples' })
    .getByRole('radio', { name: /^BREAK_96/ })
    .check()
  const open = page.getByRole('button', { name: 'Slice BREAK_96 into a kit' })
  const dialog = page.getByRole('dialog', { name: 'Slice BREAK_96 into a kit' })

  // Escape closes the dialog and focus goes back to the button that opened it.
  await open.click()
  await expect(dialog.getByRole('slider', { name: 'Start of piece 1' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()

  await open.click()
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
    page
      .getByRole('group', { name: 'Library samples' })
      .getByRole('radio', { name: /^BREAK_96-12/ }),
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
    const file = `samples/BREAK_96/BREAK_96-${String(key + 1).padStart(2, '0')}.wav`
    expect(record).toMatchObject({ file, start: 0, end: 0 })
    expect(await readCardFile(page, 'typical', file)).not.toBeNull()
  }
  expect(manifest.kit[12]).toBe(65535)
})
