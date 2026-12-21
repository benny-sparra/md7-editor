/** User patches 258–359 on the Patches screen open the sample editor (phase 1 of patch editing). */
import { expect, test } from '@playwright/test'
import { typicalCard } from '../src/test/fixtures/cards.ts'
import { seedCard } from './support/card.ts'
import { readCardFile } from './support/opfs.ts'
import { openDetails } from './support/patches.ts'
import { openCardAsSet } from './support/sets.ts'

test('lists user patches after the factory ones and edits one under its name', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await openCardAsSet(page)

  await page.getByRole('link', { name: 'Synth' }).click()
  const user = page.getByRole('tab', { name: 'User 9' })
  await user.click()
  const panel = page.getByRole('tabpanel', { name: 'User 9' })
  await expect(panel.getByRole('list', { name: 'Patches' }).locator('> li')).toHaveCount(9)

  await panel.getByRole('button', { name: 'KICK.wav', exact: true }).click()
  const shown = page.getByRole('region', { name: 'KICK.wav' })
  await shown.getByRole('button', { name: 'Edit sample' }).click()
  const editor = page.getByRole('dialog', { name: 'KICK.wav' })
  await expect(editor.getByRole('tab', { name: 'Trim and tune' })).toBeVisible()
  await expect(editor.getByRole('tab', { name: 'Edit audio' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(shown.getByRole('button', { name: 'Edit sample' })).toBeFocused()
})

test('steps through the patches from the box, before and after editing one', async ({ page }) => {
  await page.goto('/?emulator=1')
  await page.getByRole('link', { name: 'Synth' }).click()
  const box = (name: string) => page.getByRole('region', { name, exact: true })
  await expect(box('Juno A11 Brass Set 1')).toBeVisible()
  // The patch changes on a connected MD-7 too, once the keys play there.
  await page.getByRole('radio', { name: 'Browser' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'MD-7' })).toBeChecked()

  // Side by side, the columns read down one and then the next.
  // Measured once the list has slid in, or the rows sit part of the way along.
  const list = page.getByRole('list', { name: 'Patches' })
  await list.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  )
  const row = async (index: number) => (await list.locator('> li').nth(index).boundingBox())!
  const [first, second] = [await row(0), await row(1)]
  expect(second.x).toBe(first.x)
  expect(second.y).toBeGreaterThan(first.y)

  const next = page.getByRole('button', { name: 'Next patch' })
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(box('Juno A12 Brass Swell')).toBeVisible()
  await expect(next).toBeFocused()

  await page.getByRole('button', { name: 'Edit sound' }).click()
  await expect(page.getByRole('region', { name: 'Settings of Juno A12 Brass Swell' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await next.click()
  await expect(
    page.getByRole('list', { name: 'Patches' }).locator('[aria-current="true"]'),
  ).toHaveText(/Juno A13 Trumpet/)
})

test('keeps the search in view down the long list, clear of focus, and shows matches from the first', async ({
  page,
}) => {
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Synth' }).click()
  const list = page.getByRole('list', { name: 'Patches' })
  await expect(list).toBeVisible()
  await page.mouse.move(400, 400)
  await page.mouse.wheel(0, 3000)
  const search = page.getByRole('searchbox', { name: 'Search patches and tags' })
  await expect(
    list.getByRole('button', { name: 'Juno A11 Brass Set 1', exact: true }),
  ).not.toBeInViewport()
  await expect(search).toBeInViewport({ ratio: 1 })

  // Tabbing back up the list, the focused row isn't hidden under the header.
  await list.getByRole('button', { name: 'Juno A81 Gong (play low chords)', exact: true }).focus()
  for (let press = 0; press < 40; press += 1) await page.keyboard.press('Shift+Tab')
  const header = await page.locator('[data-sticky-header]').boundingBox()
  const focused = await page.locator(':focus').boundingBox()
  expect(focused!.y).toBeGreaterThanOrEqual(header!.y + header!.height)

  await search.fill('trumpet')
  await expect(list.getByRole('button', { name: 'Juno A13 Trumpet', exact: true })).toBeInViewport()
  await expect(search).toBeFocused()
})

test('tags factory patches with the tag picker, suggests the tags in use and finds them', async ({
  page,
}) => {
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Synth' }).click()

  const tagPatch = async (patch: string, typed: string) => {
    await page.getByRole('button', { name: patch, exact: true }).click()
    await page.getByRole('button', { name: `Tag ${patch}` }).click()
    const dialog = page.getByRole('dialog', { name: `Tags for ${patch}` })
    const field = dialog.getByRole('textbox', { name: 'New tag' })
    await expect(field).toBeFocused()
    await field.fill(typed)
    await field.press('Enter')
    return dialog
  }

  const first = await tagPatch('Juno A11 Brass Set 1', 'horns, intro')
  await expect(first.getByRole('checkbox', { name: 'intro' })).toBeChecked()
  await first.getByRole('button', { name: 'Close' }).click()
  await expect(first).toBeHidden()

  // The next patch's picker suggests both tags, unticked, and ticks one on.
  const second = await tagPatch('Juno A12 Brass Swell', '')
  const horns = second.getByRole('checkbox', { name: 'horns' })
  await expect(horns).not.toBeChecked()
  // Ticked once it's saved, so a click rather than check().
  await horns.click()
  await expect(horns).toBeChecked()
  await expect(second.getByRole('status')).toHaveText('Tagged Juno A12 Brass Swell horns.')
  await page.keyboard.press('Escape')
  await expect(second).toBeHidden()

  await page.getByRole('searchbox', { name: 'Search patches and tags' }).fill('horns intro')
  await expect(page.getByText('1 patch', { exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search patches and tags' }).fill('')

  // The chosen patch's panel opens the same picker, and shows its tags.
  await page.getByRole('button', { name: 'Juno A12 Brass Swell', exact: true }).click()
  await page.getByRole('button', { name: 'Tag Juno A12 Brass Swell' }).click()
  const picker = page.getByRole('dialog', { name: 'Tags for Juno A12 Brass Swell' })
  await picker.getByRole('checkbox', { name: 'intro' }).click()
  await picker.getByRole('button', { name: 'Close' }).click()
  await expect(
    page.getByRole('list', { name: 'Tags for Juno A12 Brass Swell' }).getByRole('listitem'),
  ).toHaveText(['horns', 'intro'])
  await page.getByRole('button', { name: 'Take intro off Juno A12 Brass Swell' }).click()
  await page.getByRole('button', { name: 'Take horns off Juno A12 Brass Swell' }).click()
  await expect(page.getByRole('list', { name: 'Tags for Juno A12 Brass Swell' })).toHaveCount(0)
})

test('saves an edited patch to the card, then takes it off once it’s reset', async ({ page }) => {
  await seedCard(page, typicalCard())
  await page.goto('/?emulator=0')
  await page.getByRole('link', { name: 'Synth' }).click()
  await openDetails(page, 'Juno A12 Brass Swell')
  const settings = page.getByRole('region', { name: 'Settings of Juno A12 Brass Swell' })
  await settings.getByRole('slider').first().press('ArrowUp')
  await expect(page.getByRole('button', { name: 'Reset to factory' })).toBeVisible()

  await page.keyboard.press('Escape')
  const save = page.getByRole('button', { name: 'Save edits to SD card' })
  await save.click()
  await page.getByRole('button', { name: 'Choose card…' }).click()
  const dialog = page.getByRole('dialog', { name: /^Save edited patches to / })
  await expect(dialog.getByRole('region', { name: 'Your versions to save' })).toContainText(
    'Juno A12 Brass Swell',
  )
  expect(await readCardFile(page, 'typical', 'patches.txt')).toBeNull()
  await dialog.getByRole('button', { name: 'Save to card' }).click()
  await expect(page.getByText(/^Edited patches saved\./)).toBeVisible()
  expect(await readCardFile(page, 'typical', 'patches.txt')).toMatch(/^MD7-PATCHES 1\n1 v1\S+\n$/)

  await page.getByRole('button', { name: 'Edit sound' }).click()
  await page.getByRole('button', { name: 'Reset to factory' }).click()
  const reset = page.getByRole('dialog', { name: 'Reset Juno A12 Brass Swell?' })
  await reset.getByRole('button', { name: 'Reset to factory' }).click()
  // Focus is on the settings again, once the question has gone.
  await expect(settings).toBeFocused()
  await page.keyboard.press('Escape')
  await save.click()
  await expect(
    dialog.getByRole('region', { name: 'Going back to the factory sound' }),
  ).toContainText('Juno A12 Brass Swell')
  await dialog.getByRole('button', { name: 'Save to card' }).click()
  await expect(dialog).toBeHidden()
  expect(await readCardFile(page, 'typical', 'patches.txt')).toBe('MD7-PATCHES 1\n')
})
