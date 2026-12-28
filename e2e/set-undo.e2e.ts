/** Undo and redo of the active set's edits on Pads and Samples, on a set made from a card. */
import { expect, test, type Page } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { openCardAsSet } from './support/sets.ts'

const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true })
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true })

/** The slot saved for C4 in the browser's copy of the set. */
const savedC4 = (page: Page) =>
  page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.addEventListener('success', () => resolve(request.result))
        request.addEventListener('error', () => reject(new Error(String(request.error))))
      })
    const db = await done(indexedDB.open('md7-editor'))
    const sets: { name: string; info: { kit: number[] } }[] = await done(
      db.transaction('sets').objectStore('sets').getAll(),
    )
    db.close()
    return sets.find(({ name }) => name === 'typical')?.info.kit[0]
  })

test.beforeEach(async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)
})

test('undoes and redoes a pad by button and shortcut, without moving, and saves it', async ({
  page,
}) => {
  // The screen grows a little as it arrives, which would move what is measured here.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('link', { name: 'Pads' }).click()
  const kick = page.getByRole('button', { name: 'C4: KICK.wav' })
  const empty = page.getByRole('button', { name: 'C4: Empty' })
  await expect(undo(page)).toHaveAccessibleDescription('Nothing to undo.')
  // Where it is beside the search, as the page itself scrolls to the button.
  const place = async () => {
    const [button, search] = [undo(page), page.getByRole('searchbox', { name: 'Search samples' })]
    const [a, b] = [(await button.boundingBox())!, (await search.boundingBox())!]
    return [Math.round(b.x - a.x), Math.round(b.y - a.y)]
  }
  const before = await place()

  await kick.focus()
  await page.keyboard.press('Delete')
  await expect(empty).toBeVisible()
  await expect(undo(page)).toHaveAccessibleDescription('C4 cleared')
  await undo(page).click()
  await expect(kick).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Undone: C4 cleared.' })).toBeVisible()
  await expect(undo(page)).toBeFocused()
  expect(await place()).toEqual(before)

  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(empty).toBeVisible()
  await expect.poll(() => savedC4(page)).toBe(65_535)

  // In the search it undoes the typing instead.
  const search = page.getByRole('searchbox', { name: 'Search samples' })
  await search.pressSequentially('sn')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(search).not.toHaveValue('sn')
  await expect(empty).toBeVisible()

  await empty.focus()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(kick).toBeVisible()

  // The undo autosaves like any edit; the history lasts only until the page is left.
  await expect.poll(() => savedC4(page)).toBe(258)
  await page.reload()
  await expect(kick).toBeVisible()
  await expect(undo(page)).toHaveAccessibleDescription('Nothing to undo.')
})

test('undoes a sliced loop in one step, and keeps the slices in the Library', async ({ page }) => {
  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('tab', { name: /^Library/ }).click()
  const list = page.getByRole('group', { name: 'Samples' })
  await list.getByText('BREAK_96', { exact: true }).click()
  await page.getByRole('button', { name: 'BREAK_96 actions' }).click()
  await page.getByRole('menuitem', { name: 'Slice into kit…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Slice BREAK_96 into a kit' })
  await dialog.getByRole('button', { name: 'Make kit' }).click()
  await expect(dialog).toHaveCount(0)

  await expect(undo(page)).toHaveAccessibleDescription('13 samples on pads')
  await undo(page).click()
  await expect(undo(page)).toHaveAccessibleDescription('Nothing to undo.')
  await expect(list.getByRole('radio', { name: /^BREAK_96-13/ })).toBeVisible()
  await page.getByRole('link', { name: 'Pads' }).click()
  await expect(page.getByRole('button', { name: 'C4: KICK.wav' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'C5: Empty' })).toBeVisible()
  // The history follows from one screen to the other.
  await redo(page).click()
  await expect(page.getByRole('button', { name: 'C5: BREAK_96-13.wav' })).toBeVisible()
})

test('undoes one drag of a tuning knob at a time in the slot editor', async ({ page }) => {
  await page.getByRole('link', { name: 'Pads' }).click()
  await page.getByRole('button', { name: 'Edit KICK' }).click()
  const editor = page.getByRole('region', { name: 'Edit KICK.wav' })
  const tune = editor.getByRole('slider', { name: 'Semitones' })
  const box = (await tune.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y - 20, { steps: 4 })
  // Held still for longer than separate key presses would join.
  await page.waitForTimeout(1_200)
  await page.mouse.move(x, y - 60, { steps: 4 })
  await page.mouse.up()
  await expect(tune).not.toHaveValue('0')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(tune).toHaveValue('0')
  await expect(
    editor.getByRole('button', { name: 'Undo', exact: true }),
  ).toHaveAccessibleDescription('No trim or tuning to undo for this slot.')
  await editor.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(tune).not.toHaveValue('0')
})
