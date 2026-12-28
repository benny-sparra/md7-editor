/**
 * Sending a set to the MD-7's own card over USB (docs/plan/sysex-sync.md §8, E4). The emulator's
 * virtual MD-7 answers SysEx for an empty SD card, so this runs the real hook, adapter and session.
 */
import { expect, test, type Page } from '@playwright/test'

async function applyMenu(page: Page) {
  await page
    .getByRole('button', { name: /^Actions for / })
    .first()
    .click()
  await page.getByRole('menuitem', { name: 'Apply to card' }).click()
}

/** Opens the MD-7's card from New set's menu, with the keyboard. */
async function openOverUsb(page: Page) {
  await page.getByRole('button', { name: 'More set and card actions' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'New set from card' })).toBeFocused()
  await page.keyboard.press('End')
  await expect(page.getByRole('menuitem', { name: 'Open MD-7’s card over USB' })).toBeFocused()
  await page.keyboard.press('Enter')
}

/** The emulator opens its demo card folder on arrival; the cable is a way to switch to the MD-7's. */
async function connectOverUsb(page: Page) {
  await page.goto('/?emulator=1')
  // The demo card opens by itself; the menu's card items wait for it.
  await expect(page.getByRole('button', { name: 'Card: demo-card' })).toBeVisible()
  await openOverUsb(page)
  await expect(page.getByRole('button', { name: 'MD-7 connected' })).toBeVisible()
}

async function disconnect(page: Page) {
  await page.getByRole('button', { name: 'MD-7 connected' }).click()
  await page.getByRole('menuitem', { name: 'Disconnect' }).click()
}

test('sends the set over USB from the keyboard, then finds nothing left to send', async ({
  page,
}) => {
  await connectOverUsb(page)
  // An empty card has no sets yet.
  await expect(page.getByRole('list', { name: 'Your sets' })).toContainText('Not on MD-7')
  await applyMenu(page)

  const apply = page.getByRole('dialog', { name: /^Apply .+ to MD7$/ })
  await expect(apply.getByText(/Only the files that differ are sent/)).toBeVisible()
  await expect(apply.getByRole('region', { name: 'Files to write' })).toContainText('.wav')
  // Removing files needs the card in a reader, so the box isn't offered over USB.
  await expect(apply.getByRole('checkbox', { name: 'Remove files no longer used' })).toHaveCount(0)
  await apply.getByRole('button', { name: 'Apply', exact: true }).click()

  const next = page.getByRole('dialog', { name: 'Next, on your MD-7' })
  await expect(next.getByText(/^Applied .+ to the card\.$/)).toBeVisible({ timeout: 30_000 })
  // The MD-7 reloaded the card itself, so there is nothing to eject or restart.
  await expect(next).not.toContainText('Eject the card')
  await next.getByRole('button', { name: 'Close' }).click()

  await expect(page.getByRole('button', { name: 'MD-7 connected' })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Your sets' })).toContainText('Active on MD-7')

  // The card has everything now, matched by content, so a second look sends nothing.
  await applyMenu(page)
  const again = page.getByRole('dialog', { name: /^Apply .+ to MD7$/ })
  await expect(again).toContainText('Every file the set uses is already on the card.')
  await expect(again).toContainText('The manifest on the card already matches.')
  await again.getByRole('button', { name: 'Close' }).click()

  await disconnect(page)
  await expect(page.getByRole('button', { name: 'MD-7 connected' })).toBeHidden()

  // With no card open, New set's menu has the cable.
  await openOverUsb(page)
  await expect(page.getByRole('button', { name: 'MD-7 connected' })).toBeVisible()
})

test('offers the cable when the apply flow starts with no card open', async ({ page }) => {
  await connectOverUsb(page)
  await disconnect(page)
  await applyMenu(page)
  // Closed again, so the apply flow asks which way; the cable is one of them.
  const insert = page.getByRole('dialog', { name: 'Get your SD card ready' })
  await insert.getByRole('button', { name: 'Send over USB' }).click()
  await expect(page.getByRole('dialog', { name: /^Apply .+ to MD7$/ })).toBeVisible()
})

test('shows the set drifting from the MD-7 and sends it again from the keyboard', async ({
  page,
}) => {
  await connectOverUsb(page)
  await applyMenu(page)
  await page
    .getByRole('dialog', { name: /^Apply .+ to MD7$/ })
    .getByRole('button', { name: 'Apply', exact: true })
    .click()
  const next = page.getByRole('dialog', { name: 'Next, on your MD-7' })
  await next.getByRole('button', { name: 'Close' }).click({ timeout: 30_000 })

  const switcher = page.getByRole('button', { name: /^Set: / })
  await expect(switcher).toHaveAccessibleDescription('Active on MD-7')

  // Clear a slot here. Following the nav keeps the page, so the cable stays connected.
  await page.getByRole('link', { name: 'Samples' }).click()
  await page.getByRole('group', { name: 'Samples' }).getByText('KICK', { exact: true }).click()
  await page.getByRole('button', { name: 'Remove from set…' }).click()
  await page
    .getByRole('dialog', { name: 'Clear slot 258?' })
    .getByRole('button', { name: 'Clear slot' })
    .click()
  await expect(switcher).toHaveAccessibleDescription('Active, edited')

  await page.getByRole('link', { name: 'MD-7' }).first().click()
  // Only changes made here, so there is nothing on the MD-7 to take back.
  await expect(page.getByRole('button', { name: 'Update set' })).toHaveCount(0)
  const sets = page.getByRole('list', { name: 'Your sets' })
  await expect(sets).toContainText('Active, changes not sent')
  // The details wait in a note, which opens on focus.
  await sets.getByRole('button', { name: 'More information' }).focus()
  await expect(page.getByText(/The set was changed here and isn’t on the MD-7 yet/)).toBeVisible()

  const send = sets.getByRole('button', { name: 'Apply to card' })
  await send.focus()
  await page.keyboard.press('Enter')
  const apply = page.getByRole('dialog', { name: /^Apply .+ to MD7$/ })
  await apply.getByRole('button', { name: 'Apply', exact: true }).click()
  await next.getByRole('button', { name: 'Close' }).click({ timeout: 30_000 })
  await expect(switcher).toHaveAccessibleDescription('Active on MD-7')
})
